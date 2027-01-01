import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

type Follow = {
  id: string;
  requesterId: string;
  addresseeId: string;
  status: "pending" | "accepted";
  acceptedAt: string | null;
  createdAt: string;
};

type UserSummary = {
  id: string;
  name: string;
  email: string;
};

type FollowWithUsers = Follow & {
  requester: UserSummary;
  addressee: UserSummary;
};

type Notification = {
  id: string;
  type: string;
  entityId: string;
  actorId: string;
  readAt: string | null;
  createdAt: string;
};

// Build a JSON request with a trusted Origin header.
function jsonRequest(path: string, method: string, body?: unknown) {
  return new Request(`${BASE_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Origin: ORIGIN,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// Build an authenticated JSON request with a bearer token.
function authRequest(
  path: string,
  method: string,
  token: string,
  body?: unknown,
) {
  return new Request(`${BASE_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Origin: ORIGIN,
      Authorization: `Bearer ${token}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// Sign up a new user and optionally set the role. Return the token,
// id, name, and email.
async function signUp(role = "user", name = "Test User") {
  const email = `follow-${crypto.randomUUID()}@example.com`;
  const res = await app.request(
    jsonRequest("/api/auth/sign-up/email", "POST", {
      name,
      email,
      password: "password123",
    }),
    undefined,
    env,
  );
  expect(res.status, "sign-up must create the user").toBe(200);
  const body = await res.json<{ token: string; user: { id: string } }>();
  if (role !== "user") {
    await env.DB.prepare("UPDATE user SET role = ?, email_verified = 1 WHERE id = ?")
      .bind(role, body.user.id)
      .run();
  }
  return { token: body.token, userId: body.user.id, name, email };
}

// Create a follow request and return the response.
function createFollowRequest(token: string, addresseeId: string) {
  return app.request(
    authRequest("/api/v1/follows", "POST", token, { addresseeId }),
    undefined,
    env,
  );
}

// Create a follow request that must succeed.
async function createdFollow(token: string, addresseeId: string) {
  const res = await createFollowRequest(token, addresseeId);
  expect(res.status, "POST /api/v1/follows").toBe(201);
  return res.json<Follow>();
}

// Accept a pending follow request.
function acceptRequest(token: string, id: string) {
  return app.request(
    authRequest(`/api/v1/follows/${id}`, "PATCH", token, {
      accepted: true,
    }),
    undefined,
    env,
  );
}

// Accept a pending follow request that must succeed.
async function acceptedFollow(token: string, id: string) {
  const res = await acceptRequest(token, id);
  expect(res.status, "PATCH /api/v1/follows/{id}").toBe(200);
  return res.json<Follow>();
}

// Delete a pending follow request as the addressee.
function declineRequest(token: string, id: string) {
  return app.request(
    authRequest(`/api/v1/follows/${id}`, "DELETE", token),
    undefined,
    env,
  );
}

// Delete a pending follow request as the requester.
function cancelRequest(token: string, id: string) {
  return app.request(
    authRequest(`/api/v1/follows/${id}`, "DELETE", token),
    undefined,
    env,
  );
}

// Delete an accepted follow.
function unfollow(token: string, id: string) {
  return app.request(
    authRequest(`/api/v1/follows/${id}`, "DELETE", token),
    undefined,
    env,
  );
}

// Fetch a JSON response and check its status.
async function fetchJson<T>(token: string, path: string, status = 200) {
  const res = await app.request(authRequest(path, "GET", token), undefined, env);
  expect(res.status, `GET ${path}`).toBe(status);
  return res.json<T>();
}

// Fetch one page of one follow list view.
async function listFollows(token: string, view: string) {
  const body = await fetchJson<{ follows: FollowWithUsers[] }>(
    token,
    `/api/v1/follows?view=${view}&limit=100`,
  );
  return body.follows;
}

// Read the notifications of one user.
async function notifications(token: string) {
  const body = await fetchJson<{ notifications: Notification[] }>(
    token,
    "/api/v1/notifications",
  );
  return body.notifications;
}

// Create one track for the given user.
async function createTrack(token: string, title: string) {
  const res = await app.request(
    authRequest("/api/v1/tracks", "POST", token, { title }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/tracks must create the track").toBe(201);
  return res.json<{ id: string }>();
}

// Return true when a follow list contains the peer user id.
function hasPeer(follows: FollowWithUsers[], id: string) {
  return follows.some(
    (row) => row.requester.id === id || row.addressee.id === id,
  );
}

describe("follows", () => {
  test("creates a pending request and lists it as incoming and outgoing", async () => {
    const alice = await signUp();
    const bob = await signUp();

    const res = await createFollowRequest(alice.token, bob.userId);

    expect(res.status).toBe(201);
    const follow = await res.json<Follow>();
    expect(follow.id).toBeTruthy();
    expect(follow.requesterId).toBe(alice.userId);
    expect(follow.addresseeId).toBe(bob.userId);
    expect(follow.status).toBe("pending");
    expect(follow.acceptedAt).toBeNull();
    expect(typeof follow.createdAt).toBe("string");

    const incoming = await listFollows(bob.token, "incoming");
    expect(incoming.map((row) => row.id)).toContain(follow.id);

    const outgoing = await listFollows(alice.token, "outgoing");
    expect(outgoing.map((row) => row.id)).toContain(follow.id);
  });

  test("creates one follow_request notification for the addressee", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const follow = await createdFollow(alice.token, bob.userId);

    const rows = await notifications(bob.token);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: "follow_request",
      entityId: follow.id,
      actorId: alice.userId,
      readAt: null,
    });
    expect(typeof rows[0].id).toBe("string");
    expect(typeof rows[0].createdAt).toBe("string");
  });

  test("marks a notification read for its recipient only", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const charlie = await signUp();
    await createdFollow(alice.token, bob.userId);
    const rows = await notifications(bob.token);
    expect(rows).toHaveLength(1);
    const notification = rows[0];

    const foreign = await app.request(
      authRequest(
        `/api/v1/notifications/${notification.id}`,
        "PATCH",
        charlie.token,
        { read: true },
      ),
      undefined,
      env,
    );
    expect(foreign.status).toBe(404);

    const res = await app.request(
      authRequest(
        `/api/v1/notifications/${notification.id}`,
        "PATCH",
        bob.token,
        { read: true },
      ),
      undefined,
      env,
    );
    expect(res.status).toBe(200);
    const body = await res.json<Notification>();
    expect(typeof body.readAt).toBe("string");

    const after = await notifications(bob.token);
    expect(after[0].readAt).not.toBeNull();
  });

  test("accepts an incoming request to create a mutual follow", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const pending = await createdFollow(alice.token, bob.userId);

    const res = await acceptRequest(bob.token, pending.id);

    expect(res.status).toBe(200);
    const follow = await res.json<Follow>();
    expect(follow.id).toBe(pending.id);
    expect(follow.requesterId).toBe(alice.userId);
    expect(follow.addresseeId).toBe(bob.userId);
    expect(follow.status).toBe("accepted");
    expect(typeof follow.acceptedAt).toBe("string");
  });

  test("shows accepted follows for both users", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const pending = await createdFollow(alice.token, bob.userId);
    const accepted = await acceptRequest(bob.token, pending.id);
    expect(accepted.status).toBe(200);

    const aliceFollows = await listFollows(alice.token, "accepted");
    const bobFollows = await listFollows(bob.token, "accepted");

    expect(hasPeer(aliceFollows, bob.userId)).toBe(true);
    expect(hasPeer(bobFollows, alice.userId)).toBe(true);
  });

  test("hides pending, declined, canceled, and unfollowed follows from mutual lists", async () => {
    const alice = await signUp();
    const bob = await signUp();

    const expectEmpty = async (label: string) => {
      const aliceFollows = await listFollows(alice.token, "accepted");
      const bobFollows = await listFollows(bob.token, "accepted");
      expect(hasPeer(aliceFollows, bob.userId), label).toBe(false);
      expect(hasPeer(bobFollows, alice.userId), label).toBe(false);
    };

    const pending = await createdFollow(alice.token, bob.userId);
    await expectEmpty("pending");

    const declined = await declineRequest(bob.token, pending.id);
    expect(declined.status).toBe(204);
    await expectEmpty("declined");

    const pendingAgain = await createdFollow(alice.token, bob.userId);
    const canceled = await cancelRequest(alice.token, pendingAgain.id);
    expect(canceled.status).toBe(204);
    await expectEmpty("canceled");

    const pendingThird = await createdFollow(alice.token, bob.userId);
    const follow = await acceptedFollow(bob.token, pendingThird.id);
    const removed = await unfollow(alice.token, follow.id);
    expect(removed.status).toBe(204);
    await expectEmpty("unfollowed");
  });

  test("rejects duplicate active requests with 409", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const first = await createFollowRequest(alice.token, bob.userId);
    expect(first.status).toBe(201);

    const duplicate = await createFollowRequest(alice.token, bob.userId);
    expect(duplicate.status).toBe(409);
    expect(duplicate.headers.get("content-type")).toContain("application/json");

    const reverse = await createFollowRequest(bob.token, alice.userId);
    expect(reverse.status).toBe(409);
    expect(reverse.headers.get("content-type")).toContain("application/json");
  });

  test("rejects a self-follow", async () => {
    const alice = await signUp();

    const res = await createFollowRequest(alice.token, alice.userId);

    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toContain("application/json");
  });

  test("allows only the addressee to accept or decline", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const charlie = await signUp();
    const pending = await createdFollow(alice.token, bob.userId);

    const requesterAccept = await acceptRequest(alice.token, pending.id);
    expect(requesterAccept.status).toBe(404);
    const foreignAccept = await acceptRequest(charlie.token, pending.id);
    expect(foreignAccept.status).toBe(404);
    const foreignDecline = await declineRequest(charlie.token, pending.id);
    expect(foreignDecline.status).toBe(404);

    const declined = await declineRequest(bob.token, pending.id);
    expect(declined.status).toBe(204);

    const secondPending = await createdFollow(alice.token, bob.userId);
    const accepted = await acceptRequest(bob.token, secondPending.id);
    expect(accepted.status).toBe(200);
  });

  test("unfollows an accepted follow for both users", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const firstPending = await createdFollow(alice.token, bob.userId);
    const firstFollow = await acceptedFollow(bob.token, firstPending.id);

    const removedByAddressee = await unfollow(bob.token, firstFollow.id);
    expect(removedByAddressee.status).toBe(204);

    const aliceFollows = await listFollows(alice.token, "accepted");
    const bobFollows = await listFollows(bob.token, "accepted");
    expect(hasPeer(aliceFollows, bob.userId)).toBe(false);
    expect(hasPeer(bobFollows, alice.userId)).toBe(false);

    const secondPending = await createdFollow(bob.token, alice.userId);
    const secondFollow = await acceptedFollow(alice.token, secondPending.id);
    const removedByRequester = await unfollow(alice.token, secondFollow.id);
    expect(removedByRequester.status).toBe(204);

    const bobFollowsAfter = await listFollows(bob.token, "accepted");
    expect(hasPeer(bobFollowsAfter, alice.userId)).toBe(false);
  });

  test("keeps existing track assignments after unfollow", async () => {
    const teacher = await signUp("teacher");
    const learner = await signUp();
    const pending = await createdFollow(teacher.token, learner.userId);
    const follow = await acceptedFollow(learner.token, pending.id);
    const track = await createTrack(teacher.token, "Math");

    const assignRes = await app.request(
      authRequest(
        `/api/v1/tracks/${track.id}/assignments`,
        "POST",
        teacher.token,
        { userId: learner.userId },
      ),
      undefined,
      env,
    );
    expect(assignRes.status).toBe(201);
    const assignment = await assignRes.json<{ id: string; trackId: string }>();

    const removed = await unfollow(teacher.token, follow.id);
    expect(removed.status).toBe(204);

    const list = await fetchJson<{
      assignments: Array<{ id: string; trackId: string }>;
    }>(learner.token, "/api/v1/tracks/assignments?limit=100");
    expect(
      list.assignments.some((row) => row.id === assignment.id),
    ).toBe(true);
  });

  test("lets an admin list and delete any follow", async () => {
    const admin = await signUp("admin");
    const alice = await signUp();
    const bob = await signUp();
    const pending = await createdFollow(alice.token, bob.userId);
    const follow = await acceptedFollow(bob.token, pending.id);

    const forbidden = await app.request(
      authRequest("/api/v1/follows?view=all&limit=100", "GET", alice.token),
      undefined,
      env,
    );
    expect(forbidden.status).toBe(403);

    const list = await fetchJson<{ follows: FollowWithUsers[] }>(
      admin.token,
      "/api/v1/follows?view=all&limit=100",
    );
    expect(list.follows.map((row) => row.id)).toContain(follow.id);

    const removed = await unfollow(admin.token, follow.id);
    expect(removed.status).toBe(204);

    const aliceFollows = await listFollows(alice.token, "accepted");
    expect(hasPeer(aliceFollows, bob.userId)).toBe(false);
  });

  test("does not show another user's follows or notifications", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const charlie = await signUp();
    const pending = await createdFollow(alice.token, bob.userId);

    const incoming = await listFollows(charlie.token, "incoming");
    const outgoing = await listFollows(charlie.token, "outgoing");
    const accepted = await listFollows(charlie.token, "accepted");

    expect(incoming).toEqual([]);
    expect(outgoing).toEqual([]);
    expect(accepted).toEqual([]);
    expect(await notifications(charlie.token)).toEqual([]);
    expect(await notifications(alice.token)).toEqual([]);

    const cancelForeign = await cancelRequest(charlie.token, pending.id);
    expect(cancelForeign.status).toBe(404);
  });

  test("creates no notification for accept, decline, cancel, or unfollow", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const pending = await createdFollow(alice.token, bob.userId);
    const accepted = await acceptedFollow(bob.token, pending.id);
    expect(await notifications(alice.token)).toEqual([]);
    expect(await notifications(bob.token)).toHaveLength(1);
    const removed = await unfollow(alice.token, accepted.id);
    expect(removed.status).toBe(204);
    expect(await notifications(alice.token)).toEqual([]);
    expect(await notifications(bob.token)).toHaveLength(1);

    const charlie = await signUp();
    const dave = await signUp();
    const secondPending = await createdFollow(charlie.token, dave.userId);
    const declined = await declineRequest(dave.token, secondPending.id);
    expect(declined.status).toBe(204);
    expect(await notifications(charlie.token)).toEqual([]);
    expect(await notifications(dave.token)).toHaveLength(1);

    const erin = await signUp();
    const frank = await signUp();
    const thirdPending = await createdFollow(erin.token, frank.userId);
    const canceled = await cancelRequest(erin.token, thirdPending.id);
    expect(canceled.status).toBe(204);
    expect(await notifications(erin.token)).toEqual([]);
    expect(await notifications(frank.token)).toHaveLength(1);
  });

  test("does not create a duplicate notification on a repeated pending request", async () => {
    const alice = await signUp();
    const bob = await signUp();
    await createdFollow(alice.token, bob.userId);

    const duplicate = await createFollowRequest(alice.token, bob.userId);
    expect(duplicate.status).toBe(409);

    expect(await notifications(bob.token)).toHaveLength(1);
  });
});
