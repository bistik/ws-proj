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
  activeTrackId: string | null;
  activeTrackTitle: string | null;
};

type TrackAssignment = {
  id: string;
  userId: string;
  trackId: string;
  isActive: boolean;
  status: "pending" | "accepted";
  acceptedAt: string | null;
  trackTitle?: string;
  createdAt: string;
  updatedAt: string;
};

type AssignmentListResponse = {
  assignments: TrackAssignment[];
  page: number;
  limit: number;
  total: number;
};

type TrackOutline = {
  trackId: string;
  trackTitle: string;
  units: unknown[];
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

// Sign up a new user with a role and name.
async function signUp(role = "user", name = "Test User") {
  const email = `teacher-share-${crypto.randomUUID()}@example.com`;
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

type TestUser = Awaited<ReturnType<typeof signUp>>;

// Create one track for the given user.
async function createTrack(token: string, title: string) {
  const res = await app.request(
    authRequest("/api/v1/tracks", "POST", token, { title }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/tracks must create the track").toBe(201);
  return res.json<{ id: string; title: string }>();
}

// Create a follow request and expect 201.
async function createdFollow(token: string, addresseeId: string) {
  const res = await app.request(
    authRequest("/api/v1/follows", "POST", token, { addresseeId }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/follows").toBe(201);
  return res.json<Follow>();
}

// Accept a pending follow request and expect 200.
async function acceptedFollow(token: string, id: string) {
  const res = await app.request(
    authRequest(`/api/v1/follows/${id}`, "PATCH", token, {
      accepted: true,
    }),
    undefined,
    env,
  );
  expect(res.status, "PATCH /api/v1/follows/{id}").toBe(200);
  return res.json<Follow>();
}

// Create an accepted mutual follow between two users.
async function mutualFollow(requester: TestUser, addressee: TestUser) {
  const pending = await createdFollow(requester.token, addressee.userId);
  return acceptedFollow(addressee.token, pending.id);
}

// Delete an accepted follow.
function unfollow(token: string, id: string) {
  return app.request(
    authRequest(`/api/v1/follows/${id}`, "DELETE", token),
    undefined,
    env,
  );
}

// Fetch one page of one follow list view.
async function listFollows(token: string, view: string) {
  const res = await app.request(
    authRequest(`/api/v1/follows?view=${view}&limit=100`, "GET", token),
    undefined,
    env,
  );
  expect(res.status, `GET /api/v1/follows?view=${view}`).toBe(200);
  const body = await res.json<{ follows: FollowWithUsers[] }>();
  return body.follows;
}

// Return the id of the other participant of one follow row.
function peerId(follow: FollowWithUsers, userId: string) {
  return follow.requester.id === userId
    ? follow.addressee.id
    : follow.requester.id;
}

// Share an owned track with a target user.
function shareTrack(token: string, trackId: string, userId: string) {
  return app.request(
    authRequest(`/api/v1/tracks/${trackId}/assignments`, "POST", token, {
      userId,
    }),
    undefined,
    env,
  );
}

// Share an owned track with a target user and expect 201.
async function sharedTrack(token: string, trackId: string, userId: string) {
  const res = await shareTrack(token, trackId, userId);
  expect(res.status, "POST /api/v1/tracks/{id}/assignments").toBe(201);
  return res.json<TrackAssignment>();
}

// Accept a pending share as the target user and expect 200.
async function acceptShare(token: string, id: string) {
  const res = await app.request(
    authRequest(`/api/v1/tracks/assignments/${id}`, "PATCH", token, {
      status: "accepted",
    }),
    undefined,
    env,
  );
  expect(res.status, "PATCH /api/v1/tracks/assignments/{id}").toBe(200);
  return res.json<TrackAssignment>();
}

// Read all assignments of one user.
async function listAssignments(token: string) {
  const res = await app.request(
    authRequest("/api/v1/tracks/assignments?limit=100", "GET", token),
    undefined,
    env,
  );
  expect(res.status, "GET /api/v1/tracks/assignments").toBe(200);
  return res.json<AssignmentListResponse>();
}

// Request the latest track outline.
function getLatest(token: string) {
  return app.request(
    authRequest("/api/v1/tracks/assignments/latest", "GET", token),
    undefined,
    env,
  );
}

describe("teacher track shares", () => {
  test("shares an owned track to a mutual follower and keeps the current track unchanged", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const firstTrack = await createTrack(alice.token, "First");
    const secondTrack = await createTrack(alice.token, "Second");

    const firstShare = await sharedTrack(alice.token, firstTrack.id, bob.userId);
    expect(firstShare.status).toBe("pending");
    expect(firstShare.isActive).toBe(false);
    await acceptShare(bob.token, firstShare.id);

    const before = await getLatest(bob.token);
    expect(before.status).toBe(200);
    expect((await before.json<TrackOutline>()).trackId).toBe(firstTrack.id);

    const secondShare = await sharedTrack(
      alice.token,
      secondTrack.id,
      bob.userId,
    );
    expect(secondShare.status).toBe("pending");
    expect(secondShare.acceptedAt).toBeNull();
    expect(secondShare.isActive).toBe(false);

    const after = await getLatest(bob.token);
    expect(after.status).toBe(200);
    expect((await after.json<TrackOutline>()).trackId).toBe(firstTrack.id);

    const list = await listAssignments(bob.token);
    expect(
      list.assignments.find((row) => row.id === secondShare.id),
    ).toMatchObject({
      status: "pending",
      isActive: false,
    });
  });

  test("rejects shares to a pending follow request or an unfollowed user with 404", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const pendingTarget = await signUp("user", "Pending Target");
    const unfollowedTarget = await signUp("user", "Unfollowed Target");
    const track = await createTrack(alice.token, "Math");

    await createdFollow(alice.token, pendingTarget.userId);
    const follow = await mutualFollow(alice, unfollowedTarget);
    const removed = await unfollow(alice.token, follow.id);
    expect(removed.status).toBe(204);

    const cases = [
      ["pending follow", pendingTarget.userId],
      ["unfollowed user", unfollowedTarget.userId],
    ] as const;

    for (const [label, userId] of cases) {
      const res = await shareTrack(alice.token, track.id, userId);
      expect(res.status, label).toBe(404);
      expect(res.headers.get("content-type")).toContain("application/json");
    }
  });

  test("rejects a foreign track or an unlinked target with 404", async () => {
    const caller = await signUp("teacher", "Caller Teacher");
    const owner = await signUp("teacher", "Owner Teacher");
    const mutualTarget = await signUp("user", "Mutual Target");
    const unlinkedTarget = await signUp("user", "Unlinked Target");
    await mutualFollow(caller, mutualTarget);
    const foreignTrack = await createTrack(owner.token, "Foreign");
    const ownTrack = await createTrack(caller.token, "Own");

    const foreign = await shareTrack(
      caller.token,
      foreignTrack.id,
      mutualTarget.userId,
    );
    expect(foreign.status).toBe(404);
    expect(foreign.headers.get("content-type")).toContain("application/json");

    const unlinked = await shareTrack(
      caller.token,
      ownTrack.id,
      unlinkedTarget.userId,
    );
    expect(unlinked.status).toBe(404);
    expect(unlinked.headers.get("content-type")).toContain("application/json");
  });

  test("rejects listing or removing assignments of another teacher's track with 404", async () => {
    const owner = await signUp("teacher", "Owner Teacher");
    const other = await signUp("teacher", "Other Teacher");
    const learner = await signUp("user", "Learner");
    await mutualFollow(owner, learner);
    const track = await createTrack(owner.token, "Math");
    const assignment = await sharedTrack(owner.token, track.id, learner.userId);

    const listRes = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/assignments`, "GET", other.token),
      undefined,
      env,
    );
    expect(listRes.status).toBe(404);
    expect(listRes.headers.get("content-type")).toContain("application/json");

    const removeRes = await app.request(
      authRequest(
        `/api/v1/tracks/${track.id}/assignments/${assignment.id}`,
        "DELETE",
        other.token,
      ),
      undefined,
      env,
    );
    expect(removeRes.status).toBe(404);
    expect(removeRes.headers.get("content-type")).toContain("application/json");

    const ownerList = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/assignments`, "GET", owner.token),
      undefined,
      env,
    );
    expect(ownerList.status).toBe(200);
    const body = await ownerList.json<AssignmentListResponse>();
    expect(body.assignments.map((row) => row.id)).toContain(assignment.id);
  });

  test("lists only mutual followers through the accepted follows view", async () => {
    const teacher = await signUp("teacher", "Teacher");
    const mutual = await signUp("user", "Mutual Follower");
    const incoming = await signUp("user", "Incoming Request");
    const outgoing = await signUp("user", "Outgoing Request");
    await signUp("user", "Unlinked User");
    await mutualFollow(teacher, mutual);
    await createdFollow(incoming.token, teacher.userId);
    await createdFollow(teacher.token, outgoing.userId);

    const follows = await listFollows(teacher.token, "accepted");

    expect(follows).toHaveLength(1);
    expect(follows.map((row) => peerId(row, teacher.userId))).toEqual([
      mutual.userId,
    ]);
  });

  test("returns 403 for a teacher on the users list", async () => {
    const teacher = await signUp("teacher", "Teacher");

    const res = await app.request(
      authRequest("/api/v1/users", "GET", teacher.token),
      undefined,
      env,
    );

    expect(res.status).toBe(403);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ error: "Forbidden" });
  });

  test("rejects duplicate pending or accepted shares with 409", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");
    const first = await sharedTrack(alice.token, track.id, bob.userId);
    expect(first.status).toBe("pending");

    const duplicatePending = await shareTrack(alice.token, track.id, bob.userId);
    expect(duplicatePending.status).toBe(409);

    await acceptShare(bob.token, first.id);

    const duplicateAccepted = await shareTrack(
      alice.token,
      track.id,
      bob.userId,
    );
    expect(duplicateAccepted.status).toBe(409);
  });

  test("includes each mutual follower's active track title in accepted follows", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    const carol = await signUp("user", "Carol Learner");
    await mutualFollow(alice, bob);
    await mutualFollow(carol, alice);
    const activeTrack = await createTrack(alice.token, "Math");
    const pendingTrack = await createTrack(alice.token, "History");

    const bobShare = await sharedTrack(alice.token, activeTrack.id, bob.userId);
    await acceptShare(bob.token, bobShare.id);
    const carolShare = await sharedTrack(
      alice.token,
      pendingTrack.id,
      carol.userId,
    );
    expect(carolShare.status).toBe("pending");

    const follows = await listFollows(alice.token, "accepted");
    const bobRow = follows.find((row) => peerId(row, alice.userId) === bob.userId);
    const carolRow = follows.find(
      (row) => peerId(row, alice.userId) === carol.userId,
    );

    expect(bobRow).toMatchObject({
      activeTrackId: activeTrack.id,
      activeTrackTitle: "Math",
    });
    expect(carolRow).toMatchObject({
      activeTrackId: null,
      activeTrackTitle: null,
    });
  });
});
