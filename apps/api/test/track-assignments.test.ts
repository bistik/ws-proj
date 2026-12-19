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
  return { token: body.token, userId: body.user.id };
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
async function createAssignment(token: string, trackId: string, isActive?: boolean) {
  const body = isActive === undefined ? { trackId } : { trackId, isActive };
  const res = await app.request(
    authRequest("/api/v1/tracks/assignments", "POST", token, body),
    undefined,
    env,
  );
  expect(
    res.status,
    "POST /api/v1/tracks/assignments must create the assignment",
  ).toBe(201);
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

  test("creates an active assignment with trackTitle when isActive is omitted", async () => {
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

  test("unsets the previous active assignment on a second active create", async () => {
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

  test("keeps the current active assignment on a create with isActive false", async () => {
    const user = await signUp();
    const activeTrack = await createTrack(user.token, "Active");
    const otherTrack = await createTrack(user.token, "Other");
    const active = await createAssignment(user.token, activeTrack.id);
    const other = await createAssignment(user.token, otherTrack.id, false);

    expect(other.isActive).toBe(false);

    const activeRes = await app.request(
      authRequest(`/api/v1/tracks/assignments/${active.id}`, "GET", user.token),
      undefined,
      env,
    );
    expect(activeRes.status).toBe(200);
    expect(await activeRes.json<TrackAssignment>()).toMatchObject({
      id: active.id,
      isActive: true,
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

  test("rejects a duplicate active assignment with 409", async () => {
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

  test("lists only the active assignments of the caller", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const aliceTrack = await createTrack(alice.token, "Alice track");
    const removedTrack = await createTrack(alice.token, "Removed track");
    const bobTrack = await createTrack(bob.token, "Bob track");
    const kept = await createAssignment(alice.token, aliceTrack.id);
    const removed = await createAssignment(alice.token, removedTrack.id, false);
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
      assignments.push(await createAssignment(user.token, track.id, false));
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
    const inactive = await createAssignment(user.token, inactiveTrack.id, false);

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

  test("unsets the previous active assignment when patching to active", async () => {
    const user = await signUp();
    const firstTrack = await createTrack(user.token, "First");
    const secondTrack = await createTrack(user.token, "Second");
    const first = await createAssignment(user.token, firstTrack.id);
    const second = await createAssignment(user.token, secondTrack.id, false);

    const res = await app.request(
      authRequest(
        `/api/v1/tracks/assignments/${second.id}`,
        "PATCH",
        user.token,
        { isActive: true },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<TrackAssignment>();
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

  test("keeps the current active assignment on a failed patch", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const aliceTrack = await createTrack(alice.token, "Alice track");
    const active = await createAssignment(alice.token, aliceTrack.id);
    const bobTrack = await createTrack(bob.token, "Bob track");
    const foreign = await createAssignment(bob.token, bobTrack.id, false);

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
        authRequest("/api/v1/tracks/assignments/" + active.id, "GET", alice.token),
        undefined,
        env,
      );
      expect(check.status, label).toBe(200);
      expect(await check.json<TrackAssignment>()).toMatchObject({
        id: active.id,
        isActive: true,
      });
    }
  });

  test("leaves no active assignment after deleting the active assignment", async () => {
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
    const second = await createAssignment(user.token, secondTrack.id, false);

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
});
