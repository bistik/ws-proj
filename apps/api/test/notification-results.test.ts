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

type TrackAssignment = {
  id: string;
  userId: string;
  trackId: string;
  isActive: boolean;
  status: "pending" | "accepted";
  acceptedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type Notification = {
  id: string;
  type: string;
  entityId: string;
  actorId: string;
  actor: { id: string; name: string };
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

// Sign up a new user with a role and name.
async function signUp(role = "user", name = "Test User") {
  const email = `notify-${crypto.randomUUID()}@example.com`;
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
    await env.DB.prepare(
      "UPDATE user SET role = ?, email_verified = 1 WHERE id = ?",
    )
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

// Share an owned track with a target user and expect 201.
async function sharedTrack(token: string, trackId: string, userId: string) {
  const res = await app.request(
    authRequest(`/api/v1/tracks/${trackId}/assignments`, "POST", token, {
      userId,
    }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/tracks/{id}/assignments").toBe(201);
  return res.json<TrackAssignment>();
}

// Accept a pending share as the target user.
function acceptShare(token: string, id: string) {
  return app.request(
    authRequest(`/api/v1/tracks/assignments/${id}`, "PATCH", token, {
      status: "accepted",
    }),
    undefined,
    env,
  );
}

// Decline a pending share as the target user.
function declineShare(token: string, id: string) {
  return app.request(
    authRequest(`/api/v1/tracks/assignments/${id}`, "PATCH", token, {
      status: "declined",
    }),
    undefined,
    env,
  );
}

// Remove one assignment through the track owner route.
function removeShare(token: string, trackId: string, id: string) {
  return app.request(
    authRequest(
      `/api/v1/tracks/${trackId}/assignments/${id}`,
      "DELETE",
      token,
    ),
    undefined,
    env,
  );
}

// Create one accepted mutual follow and clear its notifications.
async function mutualFollow(
  requester: { token: string; userId: string },
  addressee: { token: string; userId: string },
) {
  const pending = await createdFollow(requester.token, addressee.userId);
  await acceptedFollow(addressee.token, pending.id);
  await env.DB.prepare("DELETE FROM notification WHERE user_id IN (?, ?)")
    .bind(requester.userId, addressee.userId)
    .run();
}

// Read the notifications of one user.
async function notifications(token: string) {
  const res = await app.request(
    authRequest("/api/v1/notifications", "GET", token),
    undefined,
    env,
  );
  expect(res.status, "GET /api/v1/notifications").toBe(200);
  const body = await res.json<{ notifications: Notification[] }>();
  return body.notifications;
}

describe("notification results", () => {
  test("creates one follow_request_accepted notification for the requester", async () => {
    const alice = await signUp("user", "Alice Requester");
    const bob = await signUp("user", "Bob Addressee");
    const pending = await createdFollow(alice.token, bob.userId);

    const res = await acceptRequest(bob.token, pending.id);
    expect(res.status, "PATCH /api/v1/follows/{id}").toBe(200);

    const requesterRows = await notifications(alice.token);
    expect(requesterRows).toHaveLength(1);
    expect(requesterRows[0]).toMatchObject({
      type: "follow_request_accepted",
      entityId: pending.id,
      actorId: bob.userId,
      readAt: null,
    });

    const addresseeRows = await notifications(bob.token);
    expect(addresseeRows).toHaveLength(1);
    expect(addresseeRows[0]).toMatchObject({
      type: "follow_request",
      entityId: pending.id,
      actorId: alice.userId,
    });
    expect(addresseeRows[0].readAt).not.toBeNull();
  });

  test("creates one follow_request_declined notification for the requester", async () => {
    const alice = await signUp("user", "Alice Requester");
    const bob = await signUp("user", "Bob Addressee");
    const pending = await createdFollow(alice.token, bob.userId);

    const res = await declineRequest(bob.token, pending.id);
    expect(res.status, "DELETE /api/v1/follows/{id}").toBe(204);

    const requesterRows = await notifications(alice.token);
    expect(requesterRows).toHaveLength(1);
    expect(requesterRows[0]).toMatchObject({
      type: "follow_request_declined",
      entityId: pending.id,
      actorId: bob.userId,
      readAt: null,
    });

    const addresseeRows = await notifications(bob.token);
    expect(addresseeRows).toHaveLength(1);
    expect(addresseeRows[0]).toMatchObject({
      type: "follow_request",
      entityId: pending.id,
      actorId: alice.userId,
    });
    expect(addresseeRows[0].readAt).not.toBeNull();
  });

  test("creates no result notification for a canceled follow request and marks the request read", async () => {
    const alice = await signUp("user", "Alice Requester");
    const bob = await signUp("user", "Bob Addressee");
    const pending = await createdFollow(alice.token, bob.userId);

    const res = await cancelRequest(alice.token, pending.id);
    expect(res.status, "DELETE /api/v1/follows/{id}").toBe(204);

    expect(await notifications(alice.token)).toEqual([]);

    const addresseeRows = await notifications(bob.token);
    expect(addresseeRows).toHaveLength(1);
    expect(addresseeRows[0]).toMatchObject({
      type: "follow_request",
      entityId: pending.id,
      actorId: alice.userId,
    });
    expect(addresseeRows[0].readAt).not.toBeNull();
  });

  test("creates one track_share_request_accepted notification for the track owner", async () => {
    const teacher = await signUp("teacher", "Teacher Owner");
    const learner = await signUp("user", "Learner User");
    await mutualFollow(teacher, learner);
    const track = await createTrack(teacher.token, "Math");
    const pending = await sharedTrack(teacher.token, track.id, learner.userId);

    const initial = await notifications(learner.token);
    expect(initial).toHaveLength(1);
    expect(initial[0]).toMatchObject({
      type: "track_share_request",
      entityId: pending.id,
      actorId: teacher.userId,
      readAt: null,
    });

    const res = await acceptShare(learner.token, pending.id);
    expect(res.status, "PATCH /api/v1/tracks/assignments/{id}").toBe(200);

    const ownerRows = await notifications(teacher.token);
    expect(ownerRows).toHaveLength(1);
    expect(ownerRows[0]).toMatchObject({
      type: "track_share_request_accepted",
      entityId: pending.id,
      actorId: learner.userId,
      readAt: null,
    });

    const learnerRows = await notifications(learner.token);
    expect(learnerRows).toHaveLength(1);
    expect(learnerRows[0]).toMatchObject({
      type: "track_share_request",
      entityId: pending.id,
      actorId: teacher.userId,
    });
    expect(learnerRows[0].readAt).not.toBeNull();
  });

  test("creates one track_share_request_declined notification for the track owner", async () => {
    const teacher = await signUp("teacher", "Teacher Owner");
    const learner = await signUp("user", "Learner User");
    await mutualFollow(teacher, learner);
    const track = await createTrack(teacher.token, "Math");
    const pending = await sharedTrack(teacher.token, track.id, learner.userId);

    const res = await declineShare(learner.token, pending.id);
    expect(res.status, "PATCH /api/v1/tracks/assignments/{id}").toBe(204);

    const ownerRows = await notifications(teacher.token);
    expect(ownerRows).toHaveLength(1);
    expect(ownerRows[0]).toMatchObject({
      type: "track_share_request_declined",
      entityId: pending.id,
      actorId: learner.userId,
      readAt: null,
    });

    const learnerRows = await notifications(learner.token);
    expect(learnerRows).toHaveLength(1);
    expect(learnerRows[0]).toMatchObject({
      type: "track_share_request",
      entityId: pending.id,
      actorId: teacher.userId,
    });
    expect(learnerRows[0].readAt).not.toBeNull();
  });

  test("creates no result notification for a canceled track share and marks the request read", async () => {
    const teacher = await signUp("teacher", "Teacher Owner");
    const learner = await signUp("user", "Learner User");
    await mutualFollow(teacher, learner);
    const track = await createTrack(teacher.token, "Math");
    const pending = await sharedTrack(teacher.token, track.id, learner.userId);

    const res = await removeShare(teacher.token, track.id, pending.id);
    expect(res.status, "DELETE /api/v1/tracks/{id}/assignments/{id}").toBe(
      204,
    );

    expect(await notifications(teacher.token)).toEqual([]);

    const learnerRows = await notifications(learner.token);
    expect(learnerRows).toHaveLength(1);
    expect(learnerRows[0]).toMatchObject({
      type: "track_share_request",
      entityId: pending.id,
      actorId: teacher.userId,
    });
    expect(learnerRows[0].readAt).not.toBeNull();
  });

  test("includes the actor summary with id and name in notifications", async () => {
    const alice = await signUp("user", "Alice Actor");
    const bob = await signUp("user", "Bob Recipient");
    const pending = await createdFollow(alice.token, bob.userId);

    const requestRows = await notifications(bob.token);
    expect(requestRows).toHaveLength(1);
    expect(requestRows[0].actor).toEqual({
      id: alice.userId,
      name: "Alice Actor",
    });

    const res = await acceptRequest(bob.token, pending.id);
    expect(res.status, "PATCH /api/v1/follows/{id}").toBe(200);

    const resultRows = await notifications(alice.token);
    expect(resultRows).toHaveLength(1);
    expect(resultRows[0].actor).toEqual({
      id: bob.userId,
      name: "Bob Recipient",
    });
  });

  test("keeps result notifications private to the recipient", async () => {
    const alice = await signUp("user", "Alice Requester");
    const bob = await signUp("user", "Bob Addressee");
    const charlie = await signUp("user", "Charlie Other");
    const pending = await createdFollow(alice.token, bob.userId);

    const res = await acceptRequest(bob.token, pending.id);
    expect(res.status, "PATCH /api/v1/follows/{id}").toBe(200);

    const aliceRows = await notifications(alice.token);
    expect(aliceRows).toHaveLength(1);
    expect(await notifications(charlie.token)).toEqual([]);

    const foreign = await app.request(
      authRequest(
        `/api/v1/notifications/${aliceRows[0].id}`,
        "PATCH",
        charlie.token,
        { read: true },
      ),
      undefined,
      env,
    );
    expect(foreign.status, "foreign notification update").toBe(404);

    const bobRows = await notifications(bob.token);
    expect(bobRows).toHaveLength(1);
    expect(bobRows[0].entityId).toBe(pending.id);
  });

  test("does not create duplicate result notifications on repeated actions", async () => {
    const alice = await signUp("user", "Alice Requester");
    const bob = await signUp("user", "Bob Addressee");
    const pendingFollow = await createdFollow(alice.token, bob.userId);

    const firstAccept = await acceptRequest(bob.token, pendingFollow.id);
    expect(firstAccept.status, "first follow accept").toBe(200);
    const secondAccept = await acceptRequest(bob.token, pendingFollow.id);
    expect(secondAccept.status, "second follow accept").toBe(404);

    const aliceRows = await notifications(alice.token);
    expect(aliceRows).toHaveLength(1);
    expect(aliceRows[0].type).toBe("follow_request_accepted");
    const bobRows = await notifications(bob.token);
    expect(bobRows).toHaveLength(1);
    expect(bobRows[0].type).toBe("follow_request");

    const teacher = await signUp("teacher", "Teacher Owner");
    const learner = await signUp("user", "Learner User");
    await mutualFollow(teacher, learner);
    const track = await createTrack(teacher.token, "Math");
    const pendingShare = await sharedTrack(
      teacher.token,
      track.id,
      learner.userId,
    );

    const firstShareAccept = await acceptShare(learner.token, pendingShare.id);
    expect(firstShareAccept.status, "first share accept").toBe(200);
    const secondShareAccept = await acceptShare(learner.token, pendingShare.id);
    expect(secondShareAccept.status, "second share accept").toBe(404);

    const ownerRows = await notifications(teacher.token);
    expect(ownerRows).toHaveLength(1);
    expect(ownerRows[0].type).toBe("track_share_request_accepted");
    const learnerRows = await notifications(learner.token);
    expect(learnerRows).toHaveLength(1);
    expect(learnerRows[0].type).toBe("track_share_request");
  });

  test("documents result notification types and actor summary in OpenAPI", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);

    type Property = { enum?: string[] };
    type Schema = { properties?: Record<string, Property> };
    const spec = await res.json<{
      components: { schemas: Record<string, Schema> };
    }>();
    const schema = spec.components.schemas.Notification;

    expect(schema?.properties).toHaveProperty("actor");
    expect(schema?.properties?.type?.enum).toEqual(
      expect.arrayContaining([
        "follow_request",
        "track_share_request",
        "follow_request_accepted",
        "follow_request_declined",
        "track_share_request_accepted",
        "track_share_request_declined",
      ]),
    );
  });
});
