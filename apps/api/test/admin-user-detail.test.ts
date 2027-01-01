import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

type Role = "user" | "teacher" | "admin";

type TestUser = {
  token: string;
  userId: string;
  name: string;
  email: string;
};

type UserDetail = {
  id: string;
  name: string;
  email: string;
  role: string;
};

type FollowPeer = {
  id: string;
  name: string;
  email: string;
};

type FollowListResponse = {
  follows: FollowPeer[];
};

type AssignmentSummary = {
  id: string;
  trackId: string;
  trackTitle: string;
  status: "pending" | "accepted";
  isActive: boolean;
};

type TrackListResponse = {
  assignments: AssignmentSummary[];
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

// Sign up a user with a chosen role, name, and email. Return the token,
// id, name, and email.
async function signUp(
  role: Role = "user",
  name = "Test User",
  email = `admin-user-${crypto.randomUUID()}@example.com`,
): Promise<TestUser> {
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
  return {
    token: body.token,
    userId: body.user.id,
    name,
    email,
  };
}

// Create a pending follow request and return the follow row.
async function createFollowRequest(token: string, addresseeId: string) {
  const res = await app.request(
    authRequest("/api/v1/follows", "POST", token, { addresseeId }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/follows").toBe(201);
  return res.json<{ id: string }>();
}

// Accept a pending follow request.
async function acceptFollow(token: string, followId: string) {
  const res = await app.request(
    authRequest(`/api/v1/follows/${followId}`, "PATCH", token, {
      accepted: true,
    }),
    undefined,
    env,
  );
  expect(res.status, "PATCH /api/v1/follows/{id}").toBe(200);
}

// Create an accepted follow from requester to addressee.
async function acceptFollowBetween(
  requester: TestUser,
  addressee: TestUser,
) {
  const follow = await createFollowRequest(requester.token, addressee.userId);
  await acceptFollow(addressee.token, follow.id);
}

// Create one track for the given user.
async function createTrack(token: string, title: string) {
  const res = await app.request(
    authRequest("/api/v1/tracks", "POST", token, { title }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/tracks").toBe(201);
  return res.json<{ id: string; title: string }>();
}

// Create one accepted assignment for the given user.
async function createAssignment(token: string, trackId: string) {
  const res = await app.request(
    authRequest("/api/v1/tracks/assignments", "POST", token, { trackId }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/tracks/assignments").toBe(201);
  return res.json<AssignmentSummary>();
}

// Fetch one admin user detail endpoint and parse the JSON body.
async function getJson<T>(
  token: string,
  path: string,
  status = 200,
): Promise<T> {
  const res = await app.request(authRequest(path, "GET", token), undefined, env);
  expect(res.status, `GET ${path}`).toBe(status);
  return res.json<T>();
}

describe("admin user detail endpoints", () => {
  test("returns one user with id, name, email, and role", async () => {
    const admin = await signUp("admin", "Admin Caller");
    const target = await signUp(
      "teacher",
      "Target Teacher",
      `target-${crypto.randomUUID()}@example.com`,
    );

    const detail = await getJson<UserDetail>(
      admin.token,
      `/api/v1/users/${target.userId}`,
    );

    expect(detail).toEqual({
      id: target.userId,
      name: target.name,
      email: target.email,
      role: "teacher",
    });
  });

  test("returns 404 for an unknown user detail", async () => {
    const admin = await signUp("admin", "Admin Caller");

    const res = await app.request(
      authRequest(`/api/v1/users/${crypto.randomUUID()}`, "GET", admin.token),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/json");
  });

  test("rejects a non-admin caller with 403 on each new endpoint", async () => {
    const target = await signUp("user", "Target User");
    const learner = await signUp("user", "Learner Caller");
    const teacher = await signUp("teacher", "Teacher Caller");
    const paths = [
      `/api/v1/users/${target.userId}`,
      `/api/v1/users/${target.userId}/follows`,
      `/api/v1/users/${target.userId}/tracks`,
    ];

    for (const [role, caller] of [
      ["learner", learner],
      ["teacher", teacher],
    ] as const) {
      for (const path of paths) {
        const res = await app.request(
          authRequest(path, "GET", caller.token),
          undefined,
          env,
        );
        expect(res.status, `${role} GET ${path}`).toBe(403);
        expect(res.headers.get("content-type")).toContain("application/json");
        expect(await res.json()).toEqual({ error: "Forbidden" });
      }
    }
  });

  test("lists the accepted follows of one user for an admin", async () => {
    const admin = await signUp("admin", "Admin Caller");
    const target = await signUp("user", "Target User");
    const requestedPeer = await signUp("user", "Requested Peer");
    const requestingPeer = await signUp("user", "Requesting Peer");
    await acceptFollowBetween(target, requestedPeer);
    await acceptFollowBetween(requestingPeer, target);

    const targetList = await getJson<FollowListResponse>(
      admin.token,
      `/api/v1/users/${target.userId}/follows`,
    );
    expect(targetList.follows).toHaveLength(2);
    expect(targetList.follows).toEqual(
      expect.arrayContaining([
        {
          id: requestedPeer.userId,
          name: requestedPeer.name,
          email: requestedPeer.email,
        },
        {
          id: requestingPeer.userId,
          name: requestingPeer.name,
          email: requestingPeer.email,
        },
      ]),
    );
    expect(targetList.follows.map((peer) => peer.id)).not.toContain(
      target.userId,
    );

    const peerList = await getJson<FollowListResponse>(
      admin.token,
      `/api/v1/users/${requestedPeer.userId}/follows`,
    );
    expect(peerList.follows).toEqual(
      expect.arrayContaining([
        {
          id: target.userId,
          name: target.name,
          email: target.email,
        },
      ]),
    );
  });

  test("excludes pending follows from the accepted follows list", async () => {
    const admin = await signUp("admin", "Admin Caller");
    const target = await signUp("user", "Target User");
    const acceptedPeer = await signUp("user", "Accepted Peer");
    const pendingOutgoing = await signUp("user", "Pending Outgoing");
    const pendingIncoming = await signUp("user", "Pending Incoming");
    await acceptFollowBetween(target, acceptedPeer);
    await createFollowRequest(target.token, pendingOutgoing.userId);
    await createFollowRequest(pendingIncoming.token, target.userId);

    const body = await getJson<FollowListResponse>(
      admin.token,
      `/api/v1/users/${target.userId}/follows`,
    );

    const ids = body.follows.map((peer) => peer.id);
    expect(ids).toEqual([acceptedPeer.userId]);
    expect(ids).not.toContain(pendingOutgoing.userId);
    expect(ids).not.toContain(pendingIncoming.userId);
  });

  test("lists the accepted non-deleted tracks of one user for an admin", async () => {
    const admin = await signUp("admin", "Admin Caller");
    const target = await signUp("teacher", "Target Teacher");
    const track = await createTrack(target.token, "Math");
    const assignment = await createAssignment(target.token, track.id);

    const body = await getJson<TrackListResponse>(
      admin.token,
      `/api/v1/users/${target.userId}/tracks`,
    );

    expect(body.assignments).toHaveLength(1);
    expect(body.assignments[0]).toMatchObject({
      id: assignment.id,
      trackId: track.id,
      trackTitle: "Math",
      status: "accepted",
      isActive: true,
    });
  });

  test("marks the current track with isActive true", async () => {
    const admin = await signUp("admin", "Admin Caller");
    const target = await signUp("teacher", "Target Teacher");
    const firstTrack = await createTrack(target.token, "First");
    const secondTrack = await createTrack(target.token, "Second");
    const first = await createAssignment(target.token, firstTrack.id);
    const second = await createAssignment(target.token, secondTrack.id);

    const body = await getJson<TrackListResponse>(
      admin.token,
      `/api/v1/users/${target.userId}/tracks`,
    );

    expect(body.assignments).toHaveLength(2);
    const byId = new Map(body.assignments.map((item) => [item.id, item]));
    expect(byId.get(first.id)).toMatchObject({ isActive: false });
    expect(byId.get(second.id)).toMatchObject({ isActive: true });
  });

  test("excludes soft-deleted tracks and assignments from the list", async () => {
    const admin = await signUp("admin", "Admin Caller");
    const target = await signUp("teacher", "Target Teacher");
    const deletedAssignmentTrack = await createTrack(target.token, "Deleted assignment");
    const deletedTrack = await createTrack(target.token, "Deleted track");
    const keptTrack = await createTrack(target.token, "Kept track");
    const deletedAssignment = await createAssignment(
      target.token,
      deletedAssignmentTrack.id,
    );
    await createAssignment(target.token, deletedTrack.id);
    const keptAssignment = await createAssignment(target.token, keptTrack.id);

    const deleteAssignmentRes = await app.request(
      authRequest(
        `/api/v1/tracks/assignments/${deletedAssignment.id}`,
        "DELETE",
        target.token,
      ),
      undefined,
      env,
    );
    expect(deleteAssignmentRes.status).toBe(204);

    const deleteTrackRes = await app.request(
      authRequest(`/api/v1/tracks/${deletedTrack.id}`, "DELETE", target.token),
      undefined,
      env,
    );
    expect(deleteTrackRes.status).toBe(204);

    const body = await getJson<TrackListResponse>(
      admin.token,
      `/api/v1/users/${target.userId}/tracks`,
    );

    expect(body.assignments.map((item) => item.id)).toEqual([
      keptAssignment.id,
    ]);
  });

  test("returns 404 for follows and tracks of an unknown user", async () => {
    const admin = await signUp("admin", "Admin Caller");
    const unknownId = crypto.randomUUID();

    for (const path of [
      `/api/v1/users/${unknownId}/follows`,
      `/api/v1/users/${unknownId}/tracks`,
    ]) {
      const res = await app.request(
        authRequest(path, "GET", admin.token),
        undefined,
        env,
      );
      expect(res.status, `GET ${path}`).toBe(404);
      expect(res.headers.get("content-type")).toContain("application/json");
    }
  });

  test("documents the admin user detail endpoints in the OpenAPI spec", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const spec = await res.json<{
      paths: Record<string, Record<string, unknown>>;
    }>();
    for (const path of [
      "/api/v1/users/{id}",
      "/api/v1/users/{id}/follows",
      "/api/v1/users/{id}/tracks",
    ]) {
      expect(spec.paths[path], `${path} must be documented`).toBeDefined();
      expect(spec.paths[path].get, `GET ${path} must be documented`).toBeDefined();
    }
  });
});
