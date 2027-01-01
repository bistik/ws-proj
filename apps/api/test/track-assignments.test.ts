import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

// Shape of one assignment in the API responses.
type TrackAssignment = {
  id: string;
  userId: string;
  trackId: string;
  isActive: boolean;
  trackTitle?: string;
  createdAt: string;
  updatedAt: string;
};

// Shape of one assignment of a track returned to a track owner.
type TrackAssignmentWithUser = TrackAssignment & {
  userName: string;
  userEmail: string;
};

// Shape of the list response.
type AssignmentListResponse = {
  assignments: TrackAssignment[];
  page: number;
  limit: number;
  total: number;
};

// Shape of a track in the tracks API responses.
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
function authRequest(path: string, method: string, token: string, body?: unknown) {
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

// Sign up a new user. Return the bearer token and the user id.
async function signUp() {
  const email = `test-${crypto.randomUUID()}@example.com`;
  const res = await app.request(
    jsonRequest("/api/auth/sign-up/email", "POST", {
      name: "Test User",
      email,
      password: "password123",
    }),
    undefined,
    env,
  );
  const body = await res.json<{ token: string; user: { id: string } }>();
  await env.DB.prepare("UPDATE user SET role = ?, email_verified = 1 WHERE id = ?")
    .bind("teacher", body.user.id)
    .run();
  return { token: body.token, userId: body.user.id };
}

// Sign up a new user with a chosen name. Return the token, id, name,
// and email.
async function signUpNamed(name: string) {
  const email = `test-${crypto.randomUUID()}@example.com`;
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
  await env.DB.prepare("UPDATE user SET role = ?, email_verified = 1 WHERE id = ?")
    .bind("teacher", body.user.id)
    .run();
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

// Create one track for the given user. Return the response body.
async function createTrack(token: string, title: string) {
  const res = await app.request(
    authRequest("/api/v1/tracks", "POST", token, { title }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/tracks must create the track").toBe(201);
  return res.json<Track>();
}

// Create one assignment for the given user. Return the response body.
async function createAssignment(token: string, trackId: string) {
  const res = await app.request(
    authRequest("/api/v1/tracks/assignments", "POST", token, { trackId }),
    undefined,
    env,
  );
  expect(
    res.status,
    "POST /api/v1/tracks/assignments must create the assignment",
  ).toBe(201);
  return res.json<TrackAssignment>();
}

// Select one assignment as the current track of the given user.
async function selectAssignment(token: string, id: string) {
  const res = await app.request(
    authRequest(`/api/v1/tracks/assignments/${id}`, "PATCH", token, {
      isActive: true,
    }),
    undefined,
    env,
  );
  expect(res.status, "PATCH select must update the assignment").toBe(200);
  return res.json<TrackAssignment>();
}

// Accept one pending shared assignment as the target user.
async function acceptAssignment(token: string, id: string) {
  const res = await app.request(
    authRequest(`/api/v1/tracks/assignments/${id}`, "PATCH", token, {
      status: "accepted",
    }),
    undefined,
    env,
  );
  expect(res.status, "PATCH accept must accept the assignment").toBe(200);
  return res.json<TrackAssignment>();
}

describe("track assignments", () => {
  test("rejects unauthenticated requests with 401", async () => {
    const id = crypto.randomUUID();
    const requests: Array<[string, string, unknown]> = [
      ["GET", "/api/v1/tracks/assignments", undefined],
      ["POST", "/api/v1/tracks/assignments", { trackId: id }],
      ["GET", `/api/v1/tracks/assignments/${id}`, undefined],
      ["PATCH", `/api/v1/tracks/assignments/${id}`, { isActive: true }],
      ["DELETE", `/api/v1/tracks/assignments/${id}`, undefined],
    ];

    for (const [method, path, body] of requests) {
      const res = await app.request(jsonRequest(path, method, body), undefined, env);
      expect(res.status, `${method} ${path}`).toBe(401);
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(await res.json()).toEqual({ error: "Unauthorized" });
    }
  });

  test("creates a current assignment with trackTitle", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "Math");

    const res = await app.request(
      authRequest("/api/v1/tracks/assignments", "POST", user.token, {
        trackId: track.id,
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<TrackAssignment>();
    expect(body.id).toBeTruthy();
    expect(body.userId).toBe(user.userId);
    expect(body.trackId).toBe(track.id);
    expect(body.isActive).toBe(true);
    expect(body.trackTitle).toBe("Math");
    expect(typeof body.createdAt).toBe("string");
    expect(typeof body.updatedAt).toBe("string");
    expect(body).not.toHaveProperty("deletedAt");
  });

  test("clears the previous current flag on a second create", async () => {
    const user = await signUp();
    const firstTrack = await createTrack(user.token, "First");
    const secondTrack = await createTrack(user.token, "Second");
    const first = await createAssignment(user.token, firstTrack.id);
    const second = await createAssignment(user.token, secondTrack.id);

    const firstRes = await app.request(
      authRequest(`/api/v1/tracks/assignments/${first.id}`, "GET", user.token),
      undefined,
      env,
    );
    expect(firstRes.status).toBe(200);
    expect(await firstRes.json<TrackAssignment>()).toMatchObject({
      id: first.id,
      isActive: false,
    });

    const list = await app.request(
      authRequest("/api/v1/tracks/assignments?limit=100", "GET", user.token),
      undefined,
      env,
    );
    expect(list.status).toBe(200);
    const listBody = await list.json<AssignmentListResponse>();
    expect(listBody.assignments).toHaveLength(2);
    expect(listBody.assignments.filter((row) => row.isActive)).toEqual([
      expect.objectContaining({ id: second.id, isActive: true }),
    ]);
  });

  test("makes a new assignment current even when another track was current", async () => {
    const user = await signUp();
    const firstTrack = await createTrack(user.token, "First");
    const secondTrack = await createTrack(user.token, "Second");
    const first = await createAssignment(user.token, firstTrack.id);

    // Create no longer accepts isActive. A legacy field must not clear the
    // current flag of the new assignment.
    const res = await app.request(
      authRequest("/api/v1/tracks/assignments", "POST", user.token, {
        trackId: secondTrack.id,
        isActive: false,
      }),
      undefined,
      env,
    );
    expect(res.status).toBe(201);
    const second = await res.json<TrackAssignment>();
    expect(second.isActive).toBe(true);

    const firstRes = await app.request(
      authRequest(`/api/v1/tracks/assignments/${first.id}`, "GET", user.token),
      undefined,
      env,
    );
    expect(firstRes.status).toBe(200);
    expect(await firstRes.json<TrackAssignment>()).toMatchObject({
      id: first.id,
      isActive: false,
    });
  });

  test("rejects an unknown, soft-deleted, or foreign track with 404", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const deleted = await createTrack(alice.token, "Deleted");
    const foreign = await createTrack(bob.token, "Bob track");

    const deleteRes = await app.request(
      authRequest(`/api/v1/tracks/${deleted.id}`, "DELETE", alice.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const cases = [
      ["unknown", crypto.randomUUID()],
      ["soft-deleted", deleted.id],
      ["foreign", foreign.id],
    ] as const;

    for (const [label, trackId] of cases) {
      const res = await app.request(
        authRequest("/api/v1/tracks/assignments", "POST", alice.token, {
          trackId,
        }),
        undefined,
        env,
      );
      expect(res.status, label).toBe(404);
      expect(res.headers.get("content-type")).toContain("application/json");
    }
  });

  test("rejects a duplicate assignment with 409", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "Math");
    await createAssignment(user.token, track.id);

    const res = await app.request(
      authRequest("/api/v1/tracks/assignments", "POST", user.token, {
        trackId: track.id,
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(409);
    expect(res.headers.get("content-type")).toContain("application/json");
  });

  test("re-assigns a track after a soft delete", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "Math");
    const first = await createAssignment(user.token, track.id);

    const deleteRes = await app.request(
      authRequest(
        `/api/v1/tracks/assignments/${first.id}`,
        "DELETE",
        user.token,
      ),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const res = await app.request(
      authRequest("/api/v1/tracks/assignments", "POST", user.token, {
        trackId: track.id,
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<TrackAssignment>();
    expect(body.id).not.toBe(first.id);
    expect(body.trackId).toBe(track.id);
    expect(body.isActive).toBe(true);
    expect(body.trackTitle).toBe("Math");
  });

  test("lists only the non-deleted assignments of the caller", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const aliceTrack = await createTrack(alice.token, "Alice track");
    const removedTrack = await createTrack(alice.token, "Removed track");
    const bobTrack = await createTrack(bob.token, "Bob track");
    const kept = await createAssignment(alice.token, aliceTrack.id);
    const removed = await createAssignment(alice.token, removedTrack.id);
    await createAssignment(bob.token, bobTrack.id);

    const deleteRes = await app.request(
      authRequest(
        `/api/v1/tracks/assignments/${removed.id}`,
        "DELETE",
        alice.token,
      ),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const res = await app.request(
      authRequest("/api/v1/tracks/assignments", "GET", alice.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<AssignmentListResponse>();
    expect(body.assignments.map((row) => row.id)).toEqual([kept.id]);
    expect(body.total).toBe(1);
    expect(body.assignments.every((row) => row.userId === alice.userId)).toBe(
      true,
    );
  });

  test("paginates and orders the assignment list", async () => {
    const user = await signUp();
    const tracks = [
      await createTrack(user.token, "One"),
      await createTrack(user.token, "Two"),
      await createTrack(user.token, "Three"),
    ];
    const assignments: TrackAssignment[] = [];
    for (const track of tracks) {
      assignments.push(await createAssignment(user.token, track.id));
    }

    const defaultRes = await app.request(
      authRequest("/api/v1/tracks/assignments", "GET", user.token),
      undefined,
      env,
    );
    expect(defaultRes.status).toBe(200);
    const defaultBody = await defaultRes.json<AssignmentListResponse>();
    expect(defaultBody.page).toBe(1);
    expect(defaultBody.limit).toBe(10);
    expect(defaultBody.total).toBe(3);
    expect(defaultBody.assignments.map((row) => row.id)).toEqual([
      assignments[2].id,
      assignments[1].id,
      assignments[0].id,
    ]);

    const ascRes = await app.request(
      authRequest("/api/v1/tracks/assignments?order=asc", "GET", user.token),
      undefined,
      env,
    );
    expect(ascRes.status).toBe(200);
    const ascBody = await ascRes.json<AssignmentListResponse>();
    expect(ascBody.assignments.map((row) => row.id)).toEqual([
      assignments[0].id,
      assignments[1].id,
      assignments[2].id,
    ]);

    const pageRes = await app.request(
      authRequest(
        "/api/v1/tracks/assignments?order=asc&limit=2&page=2",
        "GET",
        user.token,
      ),
      undefined,
      env,
    );
    expect(pageRes.status).toBe(200);
    const pageBody = await pageRes.json<AssignmentListResponse>();
    expect(pageBody.page).toBe(2);
    expect(pageBody.limit).toBe(2);
    expect(pageBody.total).toBe(3);
    expect(pageBody.assignments.map((row) => row.id)).toEqual([
      assignments[2].id,
    ]);
  });

  test("filters the assignment list by isActive", async () => {
    const user = await signUp();
    const activeTrack = await createTrack(user.token, "Active");
    const inactiveTrack = await createTrack(user.token, "Inactive");
    const active = await createAssignment(user.token, activeTrack.id);
    const inactive = await createAssignment(user.token, inactiveTrack.id);
    await selectAssignment(user.token, active.id);

    const activeRes = await app.request(
      authRequest("/api/v1/tracks/assignments?isActive=true", "GET", user.token),
      undefined,
      env,
    );
    expect(activeRes.status).toBe(200);
    const activeBody = await activeRes.json<AssignmentListResponse>();
    expect(activeBody.assignments.map((row) => row.id)).toEqual([active.id]);
    expect(activeBody.total).toBe(1);

    const inactiveRes = await app.request(
      authRequest(
        "/api/v1/tracks/assignments?isActive=false",
        "GET",
        user.token,
      ),
      undefined,
      env,
    );
    expect(inactiveRes.status).toBe(200);
    const inactiveBody = await inactiveRes.json<AssignmentListResponse>();
    expect(inactiveBody.assignments.map((row) => row.id)).toEqual([
      inactive.id,
    ]);
    expect(inactiveBody.total).toBe(1);
  });

  test("routes GET /api/v1/tracks/assignments to the assignment list", async () => {
    const user = await signUp();
    await createTrack(user.token, "Not an id");

    const res = await app.request(
      authRequest("/api/v1/tracks/assignments", "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    const body = await res.json<AssignmentListResponse>();
    expect(Array.isArray(body.assignments)).toBe(true);
  });

  test("hides a foreign, unknown, or soft-deleted assignment with 404", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const bobTrack = await createTrack(bob.token, "Bob track");
    const foreign = await createAssignment(bob.token, bobTrack.id);
    const removedTrack = await createTrack(alice.token, "Removed track");
    const removed = await createAssignment(alice.token, removedTrack.id);
    const deleteRes = await app.request(
      authRequest(
        `/api/v1/tracks/assignments/${removed.id}`,
        "DELETE",
        alice.token,
      ),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const cases = [
      ["foreign", foreign.id],
      ["unknown", crypto.randomUUID()],
      ["soft-deleted", removed.id],
    ] as const;
    const requests: Array<[string, string, unknown]> = [
      ["GET", "", undefined],
      ["PATCH", "", { isActive: true }],
      ["DELETE", "", undefined],
    ];

    for (const [label, id] of cases) {
      for (const [method, suffix, body] of requests) {
        const path = `/api/v1/tracks/assignments/${id}${suffix}`;
        const res = await app.request(
          authRequest(path, method, alice.token, body),
          undefined,
          env,
        );
        expect(res.status, `${method} ${label}`).toBe(404);
        expect(res.headers.get("content-type")).toContain("application/json");
      }
    }
  });

  test("selects a new current track and clears the previous current flag", async () => {
    const user = await signUp();
    const firstTrack = await createTrack(user.token, "First");
    const secondTrack = await createTrack(user.token, "Second");
    const first = await createAssignment(user.token, firstTrack.id);
    const second = await createAssignment(user.token, secondTrack.id);
    await selectAssignment(user.token, first.id);

    const body = await selectAssignment(user.token, second.id);

    expect(body).toMatchObject({
      id: second.id,
      isActive: true,
      trackTitle: "Second",
    });

    const firstRes = await app.request(
      authRequest(`/api/v1/tracks/assignments/${first.id}`, "GET", user.token),
      undefined,
      env,
    );
    expect(firstRes.status).toBe(200);
    expect(await firstRes.json<TrackAssignment>()).toMatchObject({
      id: first.id,
      isActive: false,
    });
  });

  test("rejects selecting another student's assignment and keeps the current assignment", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const aliceTrack = await createTrack(alice.token, "Alice track");
    const current = await createAssignment(alice.token, aliceTrack.id);
    const bobTrack = await createTrack(bob.token, "Bob track");
    const foreign = await createAssignment(bob.token, bobTrack.id);

    const cases = [
      ["unknown", crypto.randomUUID()],
      ["foreign", foreign.id],
    ] as const;

    for (const [label, id] of cases) {
      const res = await app.request(
        authRequest(
          `/api/v1/tracks/assignments/${id}`,
          "PATCH",
          alice.token,
          { isActive: true },
        ),
        undefined,
        env,
      );
      expect(res.status, label).toBe(404);

      const check = await app.request(
        authRequest("/api/v1/tracks/assignments/" + current.id, "GET", alice.token),
        undefined,
        env,
      );
      expect(check.status, label).toBe(200);
      expect(await check.json<TrackAssignment>()).toMatchObject({
        id: current.id,
        isActive: true,
      });
    }

    const bobCheck = await app.request(
      authRequest(`/api/v1/tracks/assignments/${foreign.id}`, "GET", bob.token),
      undefined,
      env,
    );
    expect(bobCheck.status).toBe(200);
    expect(await bobCheck.json<TrackAssignment>()).toMatchObject({
      id: foreign.id,
      isActive: true,
    });
  });

  test("leaves no current assignment after deleting the current assignment", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "Math");
    const active = await createAssignment(user.token, track.id);

    const res = await app.request(
      authRequest(
        `/api/v1/tracks/assignments/${active.id}`,
        "DELETE",
        user.token,
      ),
      undefined,
      env,
    );
    expect(res.status).toBe(204);

    const list = await app.request(
      authRequest(
        "/api/v1/tracks/assignments?isActive=true",
        "GET",
        user.token,
      ),
      undefined,
      env,
    );
    expect(list.status).toBe(200);
    const body = await list.json<AssignmentListResponse>();
    expect(body.assignments).toHaveLength(0);
    expect(body.total).toBe(0);
  });

  test("soft-deletes the assignments of a deleted track", async () => {
    const user = await signUp();
    const firstTrack = await createTrack(user.token, "First");
    const secondTrack = await createTrack(user.token, "Second");
    const first = await createAssignment(user.token, firstTrack.id);
    const second = await createAssignment(user.token, secondTrack.id);

    const deleteRes = await app.request(
      authRequest(`/api/v1/tracks/${firstTrack.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const row = await env.DB.prepare(
      "SELECT deleted_at as deletedAt FROM track_assignment WHERE id = ?",
    )
      .bind(first.id)
      .first<{ deletedAt: number | null }>();
    expect(row?.deletedAt).not.toBeNull();

    const firstRes = await app.request(
      authRequest(`/api/v1/tracks/assignments/${first.id}`, "GET", user.token),
      undefined,
      env,
    );
    expect(firstRes.status).toBe(404);

    const list = await app.request(
      authRequest("/api/v1/tracks/assignments", "GET", user.token),
      undefined,
      env,
    );
    expect(list.status).toBe(200);
    const body = await list.json<AssignmentListResponse>();
    expect(body.assignments.map((row) => row.id)).toEqual([second.id]);
  });

  test("documents the assignment paths and schemas in the OpenAPI spec", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);

    const spec = await res.json<{
      paths: Record<
        string,
        Record<
          string,
          { tags?: string[]; security?: Array<Record<string, string[]>> }
        >
      >;
      components: { schemas: Record<string, unknown> };
    }>();
    const collection = spec.paths["/api/v1/tracks/assignments"];
    const item = spec.paths["/api/v1/tracks/assignments/{id}"];
    expect(collection).toBeDefined();
    expect(item).toBeDefined();
    expect(Object.keys(collection)).toEqual(["get", "post"]);
    expect(Object.keys(item)).toEqual(["get", "patch", "delete"]);
    expect(collection.get.tags).toEqual(["tracks"]);
    expect(collection.post.tags).toEqual(["tracks"]);
    expect(item.get.tags).toEqual(["tracks"]);
    expect(collection.get.security).toEqual(
      expect.arrayContaining([{ bearerAuth: [] }, { cookieAuth: [] }]),
    );
    expect(Object.keys(spec.components.schemas)).toEqual(
      expect.arrayContaining(["TrackAssignment"]),
    );
  });

  test("documents the current-track contract in the OpenAPI spec", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);

    type Schema = {
      properties?: Record<string, { description?: string }>;
      description?: string;
    };
    type Operation = {
      description?: string;
      parameters?: Array<{ name?: string; description?: string }>;
    };
    const spec = await res.json<{
      paths: Record<string, Record<string, Operation>>;
      components: { schemas: Record<string, Schema> };
    }>();
    const schemas = spec.components.schemas;

    expect(schemas.CreateTrackAssignmentInput.properties).not.toHaveProperty(
      "isActive",
    );
    expect(schemas.AssignTrackUserInput.properties).not.toHaveProperty(
      "isActive",
    );
    expect(
      schemas.TrackAssignment.properties?.isActive.description?.toLowerCase(),
    ).toContain("current");
    expect(
      schemas.UpdateTrackAssignmentInput.properties?.isActive.description?.toLowerCase(),
    ).toContain("current");

    expect(
      spec.paths["/api/v1/tracks/assignments"].post.description?.toLowerCase(),
    ).toContain("current");
    expect(
      spec.paths["/api/v1/tracks/{id}/assignments"].post.description?.toLowerCase(),
    ).toContain("current");
    expect(
      spec.paths[
        "/api/v1/tracks/assignments/latest"
      ].get.description?.toLowerCase(),
    ).toContain("current");
  });
});

describe("track owner assignment management", () => {
  test("rejects unauthenticated requests to track assignment management routes with 401", async () => {
    const id = crypto.randomUUID();
    const requests: Array<[string, string, unknown]> = [
      ["GET", `/api/v1/tracks/${id}/assignments`, undefined],
      ["POST", `/api/v1/tracks/${id}/assignments`, { userId: id }],
      ["DELETE", `/api/v1/tracks/${id}/assignments/${id}`, undefined],
    ];

    for (const [method, path, body] of requests) {
      const res = await app.request(
        jsonRequest(path, method, body),
        undefined,
        env,
      );
      expect(res.status, `${method} ${path}`).toBe(401);
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(await res.json()).toEqual({ error: "Unauthorized" });
    }
  });

  test("assigns another user to an owned track with 201", async () => {
    const alice = await signUpNamed("Alice Owner");
    const bob = await signUpNamed("Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");

    const res = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/assignments`, "POST", alice.token, {
        userId: bob.userId,
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<TrackAssignmentWithUser>();
    expect(body.id).toBeTruthy();
    expect(body.userId).toBe(bob.userId);
    expect(body.trackId).toBe(track.id);
    expect(body.isActive).toBe(false);
    expect(body.status).toBe("pending");
    expect(body.acceptedAt).toBeNull();
    expect(body.trackTitle).toBe("Math");
    expect(body.userName).toBe("Bob Learner");
    expect(body.userEmail).toBe(bob.email);
    expect(typeof body.createdAt).toBe("string");
    expect(typeof body.updatedAt).toBe("string");
    expect(body).not.toHaveProperty("deletedAt");
    expect(body).not.toHaveProperty("deleted_at");
  });

  test("shows an owner-created pending assignment in the target user's list", async () => {
    const alice = await signUpNamed("Alice Owner");
    const bob = await signUpNamed("Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");

    const createRes = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/assignments`, "POST", alice.token, {
        userId: bob.userId,
      }),
      undefined,
      env,
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json<TrackAssignmentWithUser>();

    const res = await app.request(
      authRequest("/api/v1/tracks/assignments?limit=100", "GET", bob.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<AssignmentListResponse>();
    expect(body.total).toBe(1);
    expect(body.assignments).toHaveLength(1);
    expect(body.assignments[0]).toMatchObject({
      id: created.id,
      userId: bob.userId,
      trackId: track.id,
      trackTitle: "Math",
      isActive: false,
      status: "pending",
      acceptedAt: null,
    });
  });

  test("clears the previous current flag when accepting another shared track", async () => {
    const alice = await signUpNamed("Alice Owner");
    const bob = await signUpNamed("Bob Learner");
    await mutualFollow(alice, bob);
    const firstTrack = await createTrack(alice.token, "First");
    const secondTrack = await createTrack(alice.token, "Second");

    const firstRes = await app.request(
      authRequest(
        `/api/v1/tracks/${firstTrack.id}/assignments`,
        "POST",
        alice.token,
        { userId: bob.userId },
      ),
      undefined,
      env,
    );
    expect(firstRes.status).toBe(201);
    const first = await firstRes.json<TrackAssignmentWithUser>();
    const firstAccepted = await acceptAssignment(bob.token, first.id);
    expect(firstAccepted.isActive).toBe(true);

    const secondRes = await app.request(
      authRequest(
        `/api/v1/tracks/${secondTrack.id}/assignments`,
        "POST",
        alice.token,
        { userId: bob.userId },
      ),
      undefined,
      env,
    );
    expect(secondRes.status).toBe(201);
    const second = await secondRes.json<TrackAssignmentWithUser>();
    expect(second.isActive).toBe(false);
    const secondAccepted = await acceptAssignment(bob.token, second.id);
    expect(secondAccepted.isActive).toBe(true);

    const listRes = await app.request(
      authRequest("/api/v1/tracks/assignments?limit=100", "GET", bob.token),
      undefined,
      env,
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json<AssignmentListResponse>();
    expect(listBody.assignments).toHaveLength(2);
    expect(listBody.assignments.filter((row) => row.isActive)).toEqual([
      expect.objectContaining({ id: second.id, isActive: true }),
    ]);

    const trackListRes = await app.request(
      authRequest(
        `/api/v1/tracks/${firstTrack.id}/assignments`,
        "GET",
        alice.token,
      ),
      undefined,
      env,
    );
    expect(trackListRes.status).toBe(200);
    const trackListBody = await trackListRes.json<AssignmentListResponse>();
    expect(trackListBody.assignments).toHaveLength(1);
    expect(trackListBody.assignments[0]).toMatchObject({
      id: first.id,
      isActive: false,
    });
  });

  test("makes an accepted owner-created assignment current even when another track was current", async () => {
    const alice = await signUpNamed("Alice Owner");
    const bob = await signUpNamed("Bob Learner");
    await mutualFollow(alice, bob);
    const firstTrack = await createTrack(alice.token, "First");
    const secondTrack = await createTrack(alice.token, "Second");

    const firstRes = await app.request(
      authRequest(
        `/api/v1/tracks/${firstTrack.id}/assignments`,
        "POST",
        alice.token,
        { userId: bob.userId },
      ),
      undefined,
      env,
    );
    expect(firstRes.status).toBe(201);
    const first = await firstRes.json<TrackAssignmentWithUser>();
    await acceptAssignment(bob.token, first.id);

    // Create no longer accepts isActive. A legacy field must not clear the
    // current flag of the first accepted assignment.
    const secondRes = await app.request(
      authRequest(
        `/api/v1/tracks/${secondTrack.id}/assignments`,
        "POST",
        alice.token,
        { userId: bob.userId, isActive: false },
      ),
      undefined,
      env,
    );
    expect(secondRes.status).toBe(201);
    const second = await secondRes.json<TrackAssignmentWithUser>();
    expect(second.isActive).toBe(false);
    expect(second.status).toBe("pending");

    const beforeRes = await app.request(
      authRequest("/api/v1/tracks/assignments?limit=100", "GET", bob.token),
      undefined,
      env,
    );
    expect(beforeRes.status).toBe(200);
    const beforeBody = await beforeRes.json<AssignmentListResponse>();
    expect(beforeBody.assignments.filter((row) => row.isActive)).toEqual([
      expect.objectContaining({ id: first.id, isActive: true }),
    ]);

    await acceptAssignment(bob.token, second.id);

    const listRes = await app.request(
      authRequest("/api/v1/tracks/assignments?limit=100", "GET", bob.token),
      undefined,
      env,
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json<AssignmentListResponse>();
    expect(listBody.assignments).toHaveLength(2);
    expect(listBody.assignments.filter((row) => row.isActive)).toEqual([
      expect.objectContaining({ id: second.id, isActive: true }),
    ]);

    const firstCheck = await app.request(
      authRequest(`/api/v1/tracks/assignments/${first.id}`, "GET", bob.token),
      undefined,
      env,
    );
    expect(firstCheck.status).toBe(200);
    expect(await firstCheck.json<TrackAssignment>()).toMatchObject({
      id: first.id,
      isActive: false,
    });
  });

  test("rejects a duplicate assignment for the same user and track with 409", async () => {
    const alice = await signUpNamed("Alice Owner");
    const bob = await signUpNamed("Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");

    const firstRes = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/assignments`, "POST", alice.token, {
        userId: bob.userId,
      }),
      undefined,
      env,
    );
    expect(firstRes.status).toBe(201);

    const res = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/assignments`, "POST", alice.token, {
        userId: bob.userId,
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(409);
    expect(res.headers.get("content-type")).toContain("application/json");
  });

  test("re-assigns a track after the target user soft-deletes the assignment", async () => {
    const alice = await signUpNamed("Alice Owner");
    const bob = await signUpNamed("Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");

    const firstRes = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/assignments`, "POST", alice.token, {
        userId: bob.userId,
      }),
      undefined,
      env,
    );
    expect(firstRes.status).toBe(201);
    const first = await firstRes.json<TrackAssignmentWithUser>();

    const deleteRes = await app.request(
      authRequest(
        `/api/v1/tracks/assignments/${first.id}`,
        "DELETE",
        bob.token,
      ),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const res = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/assignments`, "POST", alice.token, {
        userId: bob.userId,
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<TrackAssignmentWithUser>();
    expect(body.id).not.toBe(first.id);
    expect(body.userId).toBe(bob.userId);
    expect(body.isActive).toBe(false);
    expect(body.status).toBe("pending");
    expect(body.userName).toBe("Bob Learner");
    expect(body.userEmail).toBe(bob.email);

    const accepted = await acceptAssignment(bob.token, body.id);
    expect(accepted.isActive).toBe(true);
  });

  test("rejects assigning a track to the owner without a mutual follow with 404", async () => {
    const alice = await signUpNamed("Alice Owner");
    const track = await createTrack(alice.token, "Math");

    const createRes = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/assignments`, "POST", alice.token, {
        userId: alice.userId,
      }),
      undefined,
      env,
    );
    expect(createRes.status).toBe(404);
    expect(createRes.headers.get("content-type")).toContain("application/json");
  });

  test("rejects assigning to an unknown, soft-deleted, or foreign track with 404", async () => {
    const alice = await signUpNamed("Alice Owner");
    const bob = await signUpNamed("Bob Learner");
    const deleted = await createTrack(alice.token, "Deleted");
    const foreign = await createTrack(bob.token, "Bob track");

    const deleteRes = await app.request(
      authRequest(`/api/v1/tracks/${deleted.id}`, "DELETE", alice.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const cases = [
      ["unknown", crypto.randomUUID()],
      ["soft-deleted", deleted.id],
      ["foreign", foreign.id],
    ] as const;

    for (const [label, trackId] of cases) {
      const res = await app.request(
        authRequest(
          `/api/v1/tracks/${trackId}/assignments`,
          "POST",
          alice.token,
          { userId: bob.userId },
        ),
        undefined,
        env,
      );
      expect(res.status, label).toBe(404);
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(await res.json()).toEqual({ error: "Track not found" });
    }
  });

  test("rejects assigning an unknown user with 404 User not found", async () => {
    const alice = await signUpNamed("Alice Owner");
    const track = await createTrack(alice.token, "Math");

    const res = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/assignments`, "POST", alice.token, {
        userId: crypto.randomUUID(),
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ error: "User not found" });
  });

  test("lists all non-deleted assignments of a track with user fields", async () => {
    const alice = await signUpNamed("Alice Owner");
    const bob = await signUpNamed("Bob Learner");
    const carol = await signUpNamed("Carol Learner");
    const dave = await signUpNamed("Dave Learner");
    await mutualFollow(alice, bob);
    await mutualFollow(alice, carol);
    await mutualFollow(alice, dave);
    const mainTrack = await createTrack(alice.token, "Main");
    const otherTrack = await createTrack(alice.token, "Other");

    const createOne = async (
      trackId: string,
      user: { token: string; userId: string },
    ) => {
      const res = await app.request(
        authRequest(`/api/v1/tracks/${trackId}/assignments`, "POST", alice.token, {
          userId: user.userId,
        }),
        undefined,
        env,
      );
      expect(res.status).toBe(201);
      const created = await res.json<TrackAssignmentWithUser>();
      await acceptAssignment(user.token, created.id);
      return created;
    };

    const bobMain = await createOne(mainTrack.id, bob);
    await createOne(otherTrack.id, bob);
    const carolMain = await createOne(mainTrack.id, carol);
    const daveMain = await createOne(mainTrack.id, dave);

    const deleteRes = await app.request(
      authRequest(
        `/api/v1/tracks/${mainTrack.id}/assignments/${daveMain.id}`,
        "DELETE",
        alice.token,
      ),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    await selectAssignment(carol.token, carolMain.id);

    const res = await app.request(
      authRequest(
        `/api/v1/tracks/${mainTrack.id}/assignments?limit=100&order=asc`,
        "GET",
        alice.token,
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<AssignmentListResponse>();
    expect(body.total).toBe(2);
    expect(body.assignments).toHaveLength(2);
    expect(body.assignments.map((row) => row.id).sort()).toEqual(
      [bobMain.id, carolMain.id].sort(),
    );

    for (const row of body.assignments) {
      expect(Object.keys(row).sort()).toEqual([
        "acceptedAt",
        "createdAt",
        "id",
        "isActive",
        "status",
        "trackId",
        "trackTitle",
        "updatedAt",
        "userEmail",
        "userId",
        "userName",
      ]);
      expect(row.trackId).toBe(mainTrack.id);
      expect(row.trackTitle).toBe("Main");
      expect(typeof row.isActive).toBe("boolean");
      expect(row.status).toBe("accepted");
      expect(typeof row.acceptedAt).toBe("string");
      expect(typeof row.userName).toBe("string");
      expect(typeof row.userEmail).toBe("string");
    }

    const bobRow = body.assignments.find((row) => row.id === bobMain.id);
    const carolRow = body.assignments.find((row) => row.id === carolMain.id);
    expect(bobRow).toMatchObject({
      userId: bob.userId,
      userName: "Bob Learner",
      userEmail: bob.email,
      isActive: false,
    });
    expect(carolRow).toMatchObject({
      userId: carol.userId,
      userName: "Carol Learner",
      userEmail: carol.email,
      isActive: true,
    });
  });

  test("paginates and orders the track assignment list", async () => {
    const alice = await signUpNamed("Alice Owner");
    const track = await createTrack(alice.token, "Math");
    const assignments: TrackAssignmentWithUser[] = [];
    for (let index = 0; index < 3; index += 1) {
      const learner = await signUpNamed(`Learner ${index}`);
      await mutualFollow(alice, learner);
      const res = await app.request(
        authRequest(`/api/v1/tracks/${track.id}/assignments`, "POST", alice.token, {
          userId: learner.userId,
        }),
        undefined,
        env,
      );
      expect(res.status).toBe(201);
      assignments.push(await res.json<TrackAssignmentWithUser>());
    }

    const defaultRes = await app.request(
      authRequest(
        `/api/v1/tracks/${track.id}/assignments`,
        "GET",
        alice.token,
      ),
      undefined,
      env,
    );
    expect(defaultRes.status).toBe(200);
    const defaultBody = await defaultRes.json<AssignmentListResponse>();
    expect(defaultBody.page).toBe(1);
    expect(defaultBody.limit).toBe(10);
    expect(defaultBody.total).toBe(3);
    expect(defaultBody.assignments.map((row) => row.id)).toEqual([
      assignments[2].id,
      assignments[1].id,
      assignments[0].id,
    ]);

    const ascRes = await app.request(
      authRequest(
        `/api/v1/tracks/${track.id}/assignments?order=asc`,
        "GET",
        alice.token,
      ),
      undefined,
      env,
    );
    expect(ascRes.status).toBe(200);
    const ascBody = await ascRes.json<AssignmentListResponse>();
    expect(ascBody.assignments.map((row) => row.id)).toEqual([
      assignments[0].id,
      assignments[1].id,
      assignments[2].id,
    ]);

    const pageRes = await app.request(
      authRequest(
        `/api/v1/tracks/${track.id}/assignments?order=asc&limit=2&page=2`,
        "GET",
        alice.token,
      ),
      undefined,
      env,
    );
    expect(pageRes.status).toBe(200);
    const pageBody = await pageRes.json<AssignmentListResponse>();
    expect(pageBody.page).toBe(2);
    expect(pageBody.limit).toBe(2);
    expect(pageBody.total).toBe(3);
    expect(pageBody.assignments.map((row) => row.id)).toEqual([
      assignments[2].id,
    ]);
  });

  test("rejects listing assignments of an unknown, soft-deleted, or foreign track with 404", async () => {
    const alice = await signUpNamed("Alice Owner");
    const bob = await signUpNamed("Bob Learner");
    const deleted = await createTrack(alice.token, "Deleted");
    const foreign = await createTrack(bob.token, "Bob track");

    const deleteRes = await app.request(
      authRequest(`/api/v1/tracks/${deleted.id}`, "DELETE", alice.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const cases = [
      ["unknown", crypto.randomUUID()],
      ["soft-deleted", deleted.id],
      ["foreign", foreign.id],
    ] as const;

    for (const [label, trackId] of cases) {
      const res = await app.request(
        authRequest(
          `/api/v1/tracks/${trackId}/assignments`,
          "GET",
          alice.token,
        ),
        undefined,
        env,
      );
      expect(res.status, label).toBe(404);
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(await res.json()).toEqual({ error: "Track not found" });
    }
  });

  test("deletes another user's assignment and removes it from both lists", async () => {
    const alice = await signUpNamed("Alice Owner");
    const bob = await signUpNamed("Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");

    const createRes = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/assignments`, "POST", alice.token, {
        userId: bob.userId,
      }),
      undefined,
      env,
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json<TrackAssignmentWithUser>();

    const deleteRes = await app.request(
      authRequest(
        `/api/v1/tracks/${track.id}/assignments/${created.id}`,
        "DELETE",
        alice.token,
      ),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);
    expect(await deleteRes.text()).toBe("");

    const trackListRes = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/assignments`, "GET", alice.token),
      undefined,
      env,
    );
    expect(trackListRes.status).toBe(200);
    const trackListBody = await trackListRes.json<AssignmentListResponse>();
    expect(trackListBody.total).toBe(0);
    expect(trackListBody.assignments).toHaveLength(0);

    const userListRes = await app.request(
      authRequest("/api/v1/tracks/assignments", "GET", bob.token),
      undefined,
      env,
    );
    expect(userListRes.status).toBe(200);
    const userListBody = await userListRes.json<AssignmentListResponse>();
    expect(userListBody.total).toBe(0);
    expect(userListBody.assignments).toHaveLength(0);
  });

  test("leaves no current assignment after deleting the current assignment", async () => {
    const alice = await signUpNamed("Alice Owner");
    const bob = await signUpNamed("Bob Learner");
    await mutualFollow(alice, bob);
    const activeTrack = await createTrack(alice.token, "Active");
    const inactiveTrack = await createTrack(alice.token, "Inactive");

    const activeRes = await app.request(
      authRequest(
        `/api/v1/tracks/${activeTrack.id}/assignments`,
        "POST",
        alice.token,
        { userId: bob.userId },
      ),
      undefined,
      env,
    );
    expect(activeRes.status).toBe(201);
    const active = await activeRes.json<TrackAssignmentWithUser>();

    const inactiveRes = await app.request(
      authRequest(
        `/api/v1/tracks/${inactiveTrack.id}/assignments`,
        "POST",
        alice.token,
        { userId: bob.userId },
      ),
      undefined,
      env,
    );
    expect(inactiveRes.status).toBe(201);
    const inactive = await inactiveRes.json<TrackAssignmentWithUser>();
    await acceptAssignment(bob.token, active.id);

    const deleteRes = await app.request(
      authRequest(
        `/api/v1/tracks/${activeTrack.id}/assignments/${active.id}`,
        "DELETE",
        alice.token,
      ),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const activeListRes = await app.request(
      authRequest(
        "/api/v1/tracks/assignments?isActive=true",
        "GET",
        bob.token,
      ),
      undefined,
      env,
    );
    expect(activeListRes.status).toBe(200);
    const activeListBody = await activeListRes.json<AssignmentListResponse>();
    expect(activeListBody.total).toBe(0);
    expect(activeListBody.assignments).toHaveLength(0);

    const allRes = await app.request(
      authRequest("/api/v1/tracks/assignments?limit=100", "GET", bob.token),
      undefined,
      env,
    );
    expect(allRes.status).toBe(200);
    const allBody = await allRes.json<AssignmentListResponse>();
    expect(allBody.total).toBe(1);
    expect(allBody.assignments[0]).toMatchObject({
      id: inactive.id,
      isActive: false,
      trackTitle: "Inactive",
    });
  });

  test("rejects a second delete of the same assignment with 404", async () => {
    const alice = await signUpNamed("Alice Owner");
    const bob = await signUpNamed("Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");

    const createRes = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/assignments`, "POST", alice.token, {
        userId: bob.userId,
      }),
      undefined,
      env,
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json<TrackAssignmentWithUser>();

    const firstDelete = await app.request(
      authRequest(
        `/api/v1/tracks/${track.id}/assignments/${created.id}`,
        "DELETE",
        alice.token,
      ),
      undefined,
      env,
    );
    expect(firstDelete.status).toBe(204);

    const secondDelete = await app.request(
      authRequest(
        `/api/v1/tracks/${track.id}/assignments/${created.id}`,
        "DELETE",
        alice.token,
      ),
      undefined,
      env,
    );

    expect(secondDelete.status).toBe(404);
    expect(secondDelete.headers.get("content-type")).toContain(
      "application/json",
    );
    expect(await secondDelete.json()).toEqual({
      error: "Track assignment not found",
    });
  });

  test("rejects deleting an assignment on a hidden track or with a mismatched assignment id with 404", async () => {
    const alice = await signUpNamed("Alice Owner");
    const bob = await signUpNamed("Bob Learner");
    const carol = await signUpNamed("Carol Learner");
    await mutualFollow(alice, bob);
    await mutualFollow(alice, carol);
    const track = await createTrack(alice.token, "Math");
    const otherTrack = await createTrack(alice.token, "Other");
    const deletedTrack = await createTrack(alice.token, "Deleted");
    const foreignTrack = await createTrack(bob.token, "Bob track");

    const createOnTrack = async (trackId: string, userId: string) => {
      const res = await app.request(
        authRequest(`/api/v1/tracks/${trackId}/assignments`, "POST", alice.token, {
          userId,
        }),
        undefined,
        env,
      );
      expect(res.status).toBe(201);
      return res.json<TrackAssignmentWithUser>();
    };

    const aliceAssignment = await createOnTrack(track.id, bob.userId);
    const otherAssignment = await createOnTrack(otherTrack.id, carol.userId);

    const deleteTrackRes = await app.request(
      authRequest(`/api/v1/tracks/${deletedTrack.id}`, "DELETE", alice.token),
      undefined,
      env,
    );
    expect(deleteTrackRes.status).toBe(204);

    const hiddenCases = [
      ["unknown", crypto.randomUUID()],
      ["soft-deleted", deletedTrack.id],
      ["foreign", foreignTrack.id],
    ] as const;

    for (const [label, trackId] of hiddenCases) {
      const res = await app.request(
        authRequest(
          `/api/v1/tracks/${trackId}/assignments/${aliceAssignment.id}`,
          "DELETE",
          alice.token,
        ),
        undefined,
        env,
      );
      expect(res.status, label).toBe(404);
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(await res.json()).toEqual({ error: "Track not found" });
    }

    const mismatchCases = [
      ["another track", otherAssignment.id],
      ["unknown", crypto.randomUUID()],
    ] as const;

    for (const [label, assignmentId] of mismatchCases) {
      const res = await app.request(
        authRequest(
          `/api/v1/tracks/${track.id}/assignments/${assignmentId}`,
          "DELETE",
          alice.token,
        ),
        undefined,
        env,
      );
      expect(res.status, label).toBe(404);
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(await res.json()).toEqual({
        error: "Track assignment not found",
      });
    }
  });

  test("documents the track owner assignment and user paths in the OpenAPI spec", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);

    type Operation = {
      tags?: string[];
      security?: Array<Record<string, string[]>>;
    };
    const spec = await res.json<{
      paths: Record<string, Record<string, Operation>>;
      components: { schemas: Record<string, unknown> };
    }>();

    const collection = spec.paths["/api/v1/tracks/{id}/assignments"];
    const item =
      spec.paths["/api/v1/tracks/{id}/assignments/{assignmentId}"];
    const users = spec.paths["/api/v1/users"];

    expect(
      collection,
      "The /api/v1/tracks/{id}/assignments path must exist",
    ).toBeDefined();
    expect(
      item,
      "The /api/v1/tracks/{id}/assignments/{assignmentId} path must exist",
    ).toBeDefined();
    expect(users, "The /api/v1/users path must exist").toBeDefined();
    if (!collection || !item || !users) {
      return;
    }

    expect(Object.keys(collection).sort()).toEqual(["get", "post"]);
    expect(Object.keys(item)).toEqual(["delete"]);
    expect(Object.keys(users)).toEqual(["get"]);
    expect(collection.get.tags).toEqual(["tracks"]);
    expect(collection.post.tags).toEqual(["tracks"]);
    expect(item.delete.tags).toEqual(["tracks"]);
    expect(users.get.tags).toEqual(["users"]);

    const security = expect.arrayContaining([
      { bearerAuth: [] },
      { cookieAuth: [] },
    ]);
    expect(collection.get.security).toEqual(security);
    expect(collection.post.security).toEqual(security);
    expect(item.delete.security).toEqual(security);
    expect(users.get.security).toEqual(security);

    const refs = new Set<string>();
    const collectRefs = (value: unknown) => {
      if (Array.isArray(value)) {
        for (const entry of value) {
          collectRefs(entry);
        }
        return;
      }
      if (value && typeof value === "object") {
        for (const [key, entry] of Object.entries(value)) {
          if (
            key === "$ref" &&
            typeof entry === "string" &&
            entry.startsWith("#/components/schemas/")
          ) {
            refs.add(entry.slice("#/components/schemas/".length));
          } else {
            collectRefs(entry);
          }
        }
      }
    };
    collectRefs(collection);
    collectRefs(item);
    collectRefs(users);

    expect(refs.size).toBeGreaterThan(0);
    for (const ref of refs) {
      expect(spec.components.schemas, `${ref} must exist`).toHaveProperty(ref);
    }
  });
});
