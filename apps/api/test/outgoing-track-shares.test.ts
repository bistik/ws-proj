import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

type OutgoingShare = {
  id: string;
  trackId: string;
  trackTitle: string;
  userId: string;
  userName: string;
  status: "pending";
  createdAt: string;
};

type OutgoingListResponse = {
  assignments: OutgoingShare[];
  page: number;
  limit: number;
  total: number;
};

type TrackAssignment = {
  id: string;
  userId: string;
  trackId: string;
  status: "pending" | "accepted";
};

type Track = {
  id: string;
  title: string;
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
  const email = `outgoing-${crypto.randomUUID()}@example.com`;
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

// Create one accepted mutual follow between two users.
async function mutualFollow(
  requester: { token: string; userId: string },
  addressee: { token: string; userId: string },
) {
  const pendingRes = await app.request(
    authRequest("/api/v1/follows", "POST", requester.token, {
      addresseeId: addressee.userId,
    }),
    undefined,
    env,
  );
  expect(pendingRes.status, "POST /api/v1/follows").toBe(201);
  const pending = await pendingRes.json<{ id: string }>();
  const acceptRes = await app.request(
    authRequest(`/api/v1/follows/${pending.id}`, "PATCH", addressee.token, {
      accepted: true,
    }),
    undefined,
    env,
  );
  expect(acceptRes.status, "PATCH /api/v1/follows/{id}").toBe(200);
}

// Create one track for the given user.
async function createTrack(token: string, title: string) {
  const res = await app.request(
    authRequest("/api/v1/tracks", "POST", token, { title }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/tracks must create the track").toBe(201);
  return res.json<Track>();
}

// Share an owned track with a target user and expect a pending assignment.
async function shareTrack(token: string, trackId: string, userId: string) {
  const res = await app.request(
    authRequest(`/api/v1/tracks/${trackId}/assignments`, "POST", token, {
      userId,
    }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/tracks/{id}/assignments").toBe(201);
  const assignment = await res.json<TrackAssignment>();
  expect(assignment.status).toBe("pending");
  return assignment;
}

// Accept a pending share as the target user.
async function acceptShare(token: string, id: string) {
  const res = await app.request(
    authRequest(`/api/v1/tracks/assignments/${id}`, "PATCH", token, {
      status: "accepted",
    }),
    undefined,
    env,
  );
  expect(res.status, "PATCH accept").toBe(200);
}

// Decline a pending share as the target user.
async function declineShare(token: string, id: string) {
  const res = await app.request(
    authRequest(`/api/v1/tracks/assignments/${id}`, "PATCH", token, {
      status: "declined",
    }),
    undefined,
    env,
  );
  expect(res.status, "PATCH decline").toBe(204);
}

// Read one page of outgoing pending shares of a caller.
async function listOutgoing(token: string, query = "") {
  const res = await app.request(
    authRequest(`/api/v1/tracks/assignments/outgoing${query}`, "GET", token),
    undefined,
    env,
  );
  expect(res.status, "GET /api/v1/tracks/assignments/outgoing").toBe(200);
  return res.json<OutgoingListResponse>();
}

describe("outgoing track shares", () => {
  test("lists outgoing pending shares with the required row fields", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");
    const pending = await shareTrack(alice.token, track.id, bob.userId);

    const res = await app.request(
      authRequest("/api/v1/tracks/assignments/outgoing", "GET", alice.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    const body = await res.json<OutgoingListResponse>();
    expect(body.total).toBe(1);
    expect(body.assignments).toHaveLength(1);
    const row = body.assignments[0];
    expect(Object.keys(row).sort()).toEqual([
      "createdAt",
      "id",
      "status",
      "trackId",
      "trackTitle",
      "userId",
      "userName",
    ]);
    expect(row).toMatchObject({
      id: pending.id,
      trackId: track.id,
      trackTitle: "Math",
      userId: bob.userId,
      userName: "Bob Learner",
      status: "pending",
    });
    expect(typeof row.createdAt).toBe("string");
  });

  test("excludes accepted and soft-deleted shares from the outgoing list", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    const carol = await signUp("user", "Carol Learner");
    const dave = await signUp("user", "Dave Learner");
    await mutualFollow(alice, bob);
    await mutualFollow(alice, carol);
    await mutualFollow(alice, dave);
    const track = await createTrack(alice.token, "Math");
    const kept = await shareTrack(alice.token, track.id, bob.userId);
    const accepted = await shareTrack(alice.token, track.id, carol.userId);
    await acceptShare(carol.token, accepted.id);
    const declined = await shareTrack(alice.token, track.id, dave.userId);
    await declineShare(dave.token, declined.id);

    const body = await listOutgoing(alice.token);

    expect(body.total).toBe(1);
    expect(body.assignments.map((row) => row.id)).toEqual([kept.id]);
    expect(body.assignments.map((row) => row.id)).not.toContain(accepted.id);
    expect(body.assignments.map((row) => row.id)).not.toContain(declined.id);
  });

  test("excludes shares on soft-deleted tracks from the outgoing list", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const keptTrack = await createTrack(alice.token, "Kept");
    const deletedTrack = await createTrack(alice.token, "Deleted");
    const kept = await shareTrack(alice.token, keptTrack.id, bob.userId);
    await shareTrack(alice.token, deletedTrack.id, bob.userId);

    const deleteRes = await app.request(
      authRequest(`/api/v1/tracks/${deletedTrack.id}`, "DELETE", alice.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const body = await listOutgoing(alice.token);

    expect(body.total).toBe(1);
    expect(body.assignments.map((row) => row.id)).toEqual([kept.id]);
  });

  test("excludes shares on tracks owned by another teacher", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("teacher", "Bob Owner");
    const learner = await signUp("user", "Carol Learner");
    await mutualFollow(alice, learner);
    await mutualFollow(bob, learner);
    const aliceTrack = await createTrack(alice.token, "Alice Track");
    const bobTrack = await createTrack(bob.token, "Bob Track");
    const aliceShare = await shareTrack(
      alice.token,
      aliceTrack.id,
      learner.userId,
    );
    const bobShare = await shareTrack(bob.token, bobTrack.id, learner.userId);

    const aliceList = await listOutgoing(alice.token);
    expect(aliceList.total).toBe(1);
    expect(aliceList.assignments.map((row) => row.id)).toEqual([
      aliceShare.id,
    ]);
    expect(aliceList.assignments.map((row) => row.id)).not.toContain(
      bobShare.id,
    );

    const bobList = await listOutgoing(bob.token);
    expect(bobList.total).toBe(1);
    expect(bobList.assignments.map((row) => row.id)).toEqual([bobShare.id]);
    expect(bobList.assignments.map((row) => row.id)).not.toContain(
      aliceShare.id,
    );
  });

  test("prevents a non-owner from seeing or cancelling another owner's pending share", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const carol = await signUp("teacher", "Carol Other");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");
    const pending = await shareTrack(alice.token, track.id, bob.userId);

    const carolList = await listOutgoing(carol.token);
    expect(carolList.assignments.map((row) => row.id)).not.toContain(
      pending.id,
    );

    const cancelRes = await app.request(
      authRequest(
        `/api/v1/tracks/${track.id}/assignments/${pending.id}`,
        "DELETE",
        carol.token,
      ),
      undefined,
      env,
    );
    expect(cancelRes.status).toBe(404);
    expect(cancelRes.headers.get("content-type")).toContain("application/json");

    const aliceList = await listOutgoing(alice.token);
    expect(aliceList.assignments.map((row) => row.id)).toEqual([pending.id]);
  });

  test("requires an authenticated teacher or admin caller", async () => {
    const student = await signUp("user", "Student User");
    const teacher = await signUp("teacher", "Teacher User");
    const admin = await signUp("admin", "Admin User");

    const unauthRes = await app.request(
      jsonRequest("/api/v1/tracks/assignments/outgoing", "GET"),
      undefined,
      env,
    );
    expect(unauthRes.status).toBe(401);

    const studentRes = await app.request(
      authRequest(
        "/api/v1/tracks/assignments/outgoing",
        "GET",
        student.token,
      ),
      undefined,
      env,
    );
    expect(studentRes.status).toBe(403);

    const teacherRes = await app.request(
      authRequest(
        "/api/v1/tracks/assignments/outgoing",
        "GET",
        teacher.token,
      ),
      undefined,
      env,
    );
    expect(teacherRes.status).toBe(200);

    const adminRes = await app.request(
      authRequest("/api/v1/tracks/assignments/outgoing", "GET", admin.token),
      undefined,
      env,
    );
    expect(adminRes.status).toBe(200);
  });

  test("paginates and orders the outgoing list like other assignment lists", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const track = await createTrack(alice.token, "Math");
    const shares: TrackAssignment[] = [];
    for (let index = 0; index < 3; index += 1) {
      const learner = await signUp("user", `Learner ${index}`);
      await mutualFollow(alice, learner);
      shares.push(await shareTrack(alice.token, track.id, learner.userId));
    }

    const defaultBody = await listOutgoing(alice.token);
    expect(defaultBody.page).toBe(1);
    expect(defaultBody.limit).toBe(10);
    expect(defaultBody.total).toBe(3);
    expect(defaultBody.assignments.map((row) => row.id)).toEqual([
      shares[2].id,
      shares[1].id,
      shares[0].id,
    ]);

    const ascBody = await listOutgoing(alice.token, "?order=asc");
    expect(ascBody.assignments.map((row) => row.id)).toEqual([
      shares[0].id,
      shares[1].id,
      shares[2].id,
    ]);

    const pageBody = await listOutgoing(
      alice.token,
      "?order=asc&limit=2&page=2",
    );
    expect(pageBody.page).toBe(2);
    expect(pageBody.limit).toBe(2);
    expect(pageBody.total).toBe(3);
    expect(pageBody.assignments.map((row) => row.id)).toEqual([shares[2].id]);
  });

  test("cancels one pending share and removes it from the outgoing list", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");
    const pending = await shareTrack(alice.token, track.id, bob.userId);

    const before = await listOutgoing(alice.token);
    expect(before.assignments.map((row) => row.id)).toEqual([pending.id]);

    const deleteRes = await app.request(
      authRequest(
        `/api/v1/tracks/${track.id}/assignments/${pending.id}`,
        "DELETE",
        alice.token,
      ),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const after = await listOutgoing(alice.token);
    expect(after.total).toBe(0);
    expect(after.assignments).toHaveLength(0);
  });

  test("documents the outgoing assignment path in the OpenAPI spec", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);

    type Operation = {
      tags?: string[];
      description?: string;
      security?: Array<Record<string, string[]>>;
      responses?: Record<string, unknown>;
    };
    const spec = await res.json<{
      paths: Record<string, Record<string, Operation>>;
    }>();
    const path = spec.paths["/api/v1/tracks/assignments/outgoing"];
    expect(path).toBeDefined();
    const operation = path?.get;
    expect(operation).toBeDefined();
    expect(operation?.tags).toEqual(["tracks"]);
    expect(typeof operation?.description).toBe("string");
    expect(operation?.description?.length).toBeGreaterThan(0);
    expect(operation?.security).toEqual(
      expect.arrayContaining([{ bearerAuth: [] }, { cookieAuth: [] }]),
    );
    expect(operation?.responses).toHaveProperty("200");
  });
});
