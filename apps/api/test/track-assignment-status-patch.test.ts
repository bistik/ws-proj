import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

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

// Sign up a user with a role and name.
async function signUp(role = "user", name = "Test User") {
  const email = `status-${crypto.randomUUID()}@example.com`;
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
    await env.DB.prepare("UPDATE user SET role = ? WHERE id = ?")
      .bind(role, body.user.id)
      .run();
  }
  return { token: body.token, userId: body.user.id };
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

// Send one status change through the assignment PATCH route.
function statusRequest(
  token: string,
  id: string,
  status: "accepted" | "declined",
) {
  return app.request(
    authRequest(`/api/v1/tracks/assignments/${id}`, "PATCH", token, {
      status,
    }),
    undefined,
    env,
  );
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

describe("track assignment status PATCH", () => {
  test("accepts a pending assignment with the accepted status", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");
    const pending = await sharedTrack(alice.token, track.id, bob.userId);
    expect(pending.status).toBe("pending");

    const res = await statusRequest(bob.token, pending.id, "accepted");

    expect(res.status).toBe(200);
    const body = await res.json<TrackAssignment>();
    expect(body).toMatchObject({
      id: pending.id,
      status: "accepted",
      isActive: true,
      trackTitle: "Math",
    });
    expect(typeof body.acceptedAt).toBe("string");
  });

  test("clears the previous current assignment when accepting a status", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const firstTrack = await createTrack(alice.token, "First");
    const secondTrack = await createTrack(alice.token, "Second");

    const firstPending = await sharedTrack(
      alice.token,
      firstTrack.id,
      bob.userId,
    );
    const firstRes = await statusRequest(
      bob.token,
      firstPending.id,
      "accepted",
    );
    expect(firstRes.status, "accept the first assignment").toBe(200);

    const secondPending = await sharedTrack(
      alice.token,
      secondTrack.id,
      bob.userId,
    );
    const secondRes = await statusRequest(
      bob.token,
      secondPending.id,
      "accepted",
    );
    expect(secondRes.status, "accept the second assignment").toBe(200);

    const firstGet = await app.request(
      authRequest(
        `/api/v1/tracks/assignments/${firstPending.id}`,
        "GET",
        bob.token,
      ),
      undefined,
      env,
    );
    expect(firstGet.status).toBe(200);
    expect(await firstGet.json<TrackAssignment>()).toMatchObject({
      id: firstPending.id,
      isActive: false,
    });

    const list = await listAssignments(bob.token);
    expect(list.assignments.filter((row) => row.isActive)).toEqual([
      expect.objectContaining({ id: secondPending.id, isActive: true }),
    ]);
  });

  test("declines a pending assignment with the declined status", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");
    const pending = await sharedTrack(alice.token, track.id, bob.userId);

    const res = await statusRequest(bob.token, pending.id, "declined");

    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    const row = await env.DB.prepare(
      "SELECT deleted_at AS deletedAt FROM track_assignment WHERE id = ?",
    )
      .bind(pending.id)
      .first<{ deletedAt: number | null }>();
    expect(row?.deletedAt).not.toBeNull();

    const hidden = await app.request(
      authRequest(
        `/api/v1/tracks/assignments/${pending.id}`,
        "GET",
        bob.token,
      ),
      undefined,
      env,
    );
    expect(hidden.status).toBe(404);
  });

  test("keeps the isActive update after accepting a status", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");
    const pending = await sharedTrack(alice.token, track.id, bob.userId);
    const accepted = await statusRequest(bob.token, pending.id, "accepted");
    expect(accepted.status).toBe(200);

    const res = await app.request(
      authRequest(
        `/api/v1/tracks/assignments/${pending.id}`,
        "PATCH",
        bob.token,
        { isActive: false },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    expect(await res.json<TrackAssignment>()).toMatchObject({
      id: pending.id,
      isActive: false,
    });
  });

  test("returns 404 for unavailable assignments on status updates", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    const carol = await signUp("user", "Carol Other");
    await mutualFollow(alice, bob);

    const pendingTrack = await createTrack(alice.token, "Pending");
    const pending = await sharedTrack(
      alice.token,
      pendingTrack.id,
      bob.userId,
    );

    const deletedTrack = await createTrack(alice.token, "Deleted");
    const deleted = await sharedTrack(
      alice.token,
      deletedTrack.id,
      bob.userId,
    );
    const deleteRes = await app.request(
      authRequest(
        `/api/v1/tracks/assignments/${deleted.id}`,
        "DELETE",
        bob.token,
      ),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const acceptedTrack = await createTrack(alice.token, "Accepted");
    const acceptedId = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO track_assignment " +
        "(id, user_id, track_id, is_active, accepted_at, created_at, updated_at) " +
        "VALUES (?, ?, ?, 1, unixepoch(), unixepoch(), unixepoch())",
    )
      .bind(acceptedId, bob.userId, acceptedTrack.id)
      .run();

    const cases = [
      ["missing", bob.token, crypto.randomUUID()],
      ["foreign", carol.token, pending.id],
      ["already accepted", bob.token, acceptedId],
      ["soft-deleted", bob.token, deleted.id],
    ] as const;

    for (const status of ["accepted", "declined"] as const) {
      for (const [label, token, id] of cases) {
        const res = await statusRequest(token, id, status);
        expect(res.status, `${status} on ${label} row`).toBe(404);
        expect(res.headers.get("content-type"), `${status} on ${label} row`)
          .toContain("application/json");
      }
    }
  });

  test("removes the POST accept action route", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");
    const pending = await sharedTrack(alice.token, track.id, bob.userId);

    const res = await app.request(
      authRequest(
        `/api/v1/tracks/assignments/${pending.id}/accept`,
        "POST",
        bob.token,
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
  });

  test("removes the POST decline action route", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");
    const pending = await sharedTrack(alice.token, track.id, bob.userId);

    const res = await app.request(
      authRequest(
        `/api/v1/tracks/assignments/${pending.id}/decline`,
        "POST",
        bob.token,
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
  });

  test("documents status updates and removes action routes in OpenAPI", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);

    type Schema = {
      properties?: Record<string, { enum?: string[] }>;
    };
    const spec = await res.json<{
      paths: Record<string, Record<string, unknown>>;
      components: { schemas: Record<string, Schema> };
    }>();

    expect(
      spec.paths["/api/v1/tracks/assignments/{id}/accept"],
    ).toBeUndefined();
    expect(
      spec.paths["/api/v1/tracks/assignments/{id}/decline"],
    ).toBeUndefined();

    const input = spec.components.schemas.UpdateTrackAssignmentInput;
    expect(input?.properties).toHaveProperty("isActive");
    expect(input?.properties).toHaveProperty("status");
    expect(input?.properties?.status?.enum).toEqual(
      expect.arrayContaining(["accepted", "declined"]),
    );
  });
});
