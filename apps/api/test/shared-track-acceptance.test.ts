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

type TrackOutline = {
  trackId: string;
  trackTitle: string;
  units: unknown[];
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

// Sign up a new user with a role and name.
async function signUp(role = "user", name = "Test User") {
  const email = `share-${crypto.randomUUID()}@example.com`;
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
  await env.DB.prepare(
    "DELETE FROM notification WHERE user_id IN (?, ?)",
  )
    .bind(requester.userId, addressee.userId)
    .run();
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

// Accept a pending share and expect 200.
async function acceptedShare(token: string, id: string) {
  const res = await acceptShare(token, id);
  expect(res.status, "PATCH /api/v1/tracks/assignments/{id}").toBe(200);
  return res.json<TrackAssignment>();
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

// Fetch one assignment as the target user.
function getAssignment(token: string, id: string) {
  return app.request(
    authRequest(`/api/v1/tracks/assignments/${id}`, "GET", token),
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

// Request the latest track outline.
function getLatest(token: string) {
  return app.request(
    authRequest("/api/v1/tracks/assignments/latest", "GET", token),
    undefined,
    env,
  );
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

describe("shared track acceptance", () => {
  test("creates a pending share without a current track", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");

    const assignment = await sharedTrack(alice.token, track.id, bob.userId);

    expect(assignment.id).toBeTruthy();
    expect(assignment.userId).toBe(bob.userId);
    expect(assignment.trackId).toBe(track.id);
    expect(assignment.status).toBe("pending");
    expect(assignment.acceptedAt).toBeNull();
    expect(assignment.isActive).toBe(false);

    const list = await listAssignments(bob.token);
    expect(list.assignments).toHaveLength(1);
    expect(list.assignments[0]).toMatchObject({
      id: assignment.id,
      status: "pending",
      acceptedAt: null,
      isActive: false,
    });

    const latest = await getLatest(bob.token);
    expect(latest.status).toBe(404);
    expect(await latest.json()).toEqual({
      error: "Track assignment not found",
    });
  });

  test("accepts a pending share and makes the track current", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");
    const pending = await sharedTrack(alice.token, track.id, bob.userId);
    expect(pending.status).toBe("pending");

    const assignment = await acceptedShare(bob.token, pending.id);

    expect(assignment.id).toBe(pending.id);
    expect(assignment.status).toBe("accepted");
    expect(typeof assignment.acceptedAt).toBe("string");
    expect(assignment.isActive).toBe(true);

    const latest = await getLatest(bob.token);
    expect(latest.status).toBe(200);
    const outline = await latest.json<TrackOutline>();
    expect(outline.trackId).toBe(track.id);
    expect(outline.trackTitle).toBe("Math");

    const list = await listAssignments(bob.token);
    expect(list.assignments[0]).toMatchObject({
      id: pending.id,
      status: "accepted",
      isActive: true,
    });
  });

  test("clears the previous current flag when accepting a share", async () => {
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
    expect(firstPending.status).toBe("pending");
    const first = await acceptedShare(bob.token, firstPending.id);

    const secondPending = await sharedTrack(
      alice.token,
      secondTrack.id,
      bob.userId,
    );
    expect(secondPending.status).toBe("pending");
    expect(secondPending.isActive).toBe(false);

    const before = await getLatest(bob.token);
    expect(before.status).toBe(200);
    expect((await before.json<TrackOutline>()).trackId).toBe(firstTrack.id);

    const second = await acceptedShare(bob.token, secondPending.id);
    expect(second.isActive).toBe(true);

    const firstRes = await getAssignment(bob.token, first.id);
    expect(firstRes.status).toBe(200);
    expect(await firstRes.json<TrackAssignment>()).toMatchObject({
      id: first.id,
      isActive: false,
    });

    const list = await listAssignments(bob.token);
    expect(list.assignments.filter((row) => row.isActive)).toEqual([
      expect.objectContaining({ id: second.id, isActive: true }),
    ]);
  });

  test("rejects selecting a pending share as the current track", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");
    const pending = await sharedTrack(alice.token, track.id, bob.userId);
    expect(pending.status).toBe("pending");

    const res = await app.request(
      authRequest(
        `/api/v1/tracks/assignments/${pending.id}`,
        "PATCH",
        bob.token,
        { isActive: true },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
    const row = await getAssignment(bob.token, pending.id);
    expect(row.status).toBe(200);
    expect(await row.json<TrackAssignment>()).toMatchObject({
      id: pending.id,
      status: "pending",
      acceptedAt: null,
      isActive: false,
    });

    const latest = await getLatest(bob.token);
    expect(latest.status).toBe(404);
  });

  test("declines a pending share and soft-deletes the row", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");
    const pending = await sharedTrack(alice.token, track.id, bob.userId);
    expect(pending.status).toBe("pending");

    const res = await declineShare(bob.token, pending.id);

    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");

    const row = await env.DB.prepare(
      "SELECT deleted_at AS deletedAt FROM track_assignment WHERE id = ?",
    )
      .bind(pending.id)
      .first<{ deletedAt: number | null }>();
    expect(row?.deletedAt).not.toBeNull();

    const hidden = await getAssignment(bob.token, pending.id);
    expect(hidden.status).toBe(404);

    const list = await listAssignments(bob.token);
    expect(list.assignments.map((item) => item.id)).not.toContain(pending.id);

    const rows = await notifications(bob.token);
    expect(rows).toHaveLength(1);
    expect(rows[0].type).toBe("track_share_request");
  });

  test("ignores pending and declined shares in the latest outline", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const acceptedTrack = await createTrack(alice.token, "Accepted");
    const pendingTrack = await createTrack(alice.token, "Pending");

    const acceptedPending = await sharedTrack(
      alice.token,
      acceptedTrack.id,
      bob.userId,
    );
    expect(acceptedPending.status).toBe("pending");
    const accepted = await acceptedShare(bob.token, acceptedPending.id);

    const clearRes = await app.request(
      authRequest(`/api/v1/tracks/assignments/${accepted.id}`, "PATCH", bob.token, {
        isActive: false,
      }),
      undefined,
      env,
    );
    expect(clearRes.status).toBe(200);

    const pending = await sharedTrack(
      alice.token,
      pendingTrack.id,
      bob.userId,
    );
    expect(pending.status).toBe("pending");

    const withPending = await getLatest(bob.token);
    expect(withPending.status).toBe(200);
    expect((await withPending.json<TrackOutline>()).trackId).toBe(
      acceptedTrack.id,
    );

    const declined = await declineShare(bob.token, pending.id);
    expect(declined.status).toBe(204);

    const withDeclined = await getLatest(bob.token);
    expect(withDeclined.status).toBe(200);
    expect((await withDeclined.json<TrackOutline>()).trackId).toBe(
      acceptedTrack.id,
    );
  });

  test("excludes pending shares from the accepted assignment list", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const acceptedTrack = await createTrack(alice.token, "Accepted");
    const pendingTrack = await createTrack(alice.token, "Pending");

    const acceptedPending = await sharedTrack(
      alice.token,
      acceptedTrack.id,
      bob.userId,
    );
    expect(acceptedPending.status).toBe("pending");
    const accepted = await acceptedShare(bob.token, acceptedPending.id);

    const pending = await sharedTrack(
      alice.token,
      pendingTrack.id,
      bob.userId,
    );
    expect(pending.status).toBe("pending");

    const list = await listAssignments(bob.token);
    const acceptedRows = list.assignments.filter(
      (row) => row.status === "accepted",
    );
    const pendingRows = list.assignments.filter(
      (row) => row.status === "pending",
    );

    expect(acceptedRows.map((row) => row.id)).toEqual([accepted.id]);
    expect(pendingRows.map((row) => row.id)).toEqual([pending.id]);
    expect(acceptedRows.map((row) => row.id)).not.toContain(pending.id);
  });

  test("rejects accepting a share after the owner removes it", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");
    const pending = await sharedTrack(alice.token, track.id, bob.userId);
    expect(pending.status).toBe("pending");

    const removed = await removeShare(alice.token, track.id, pending.id);
    expect(removed.status).toBe(204);

    const res = await acceptShare(bob.token, pending.id);

    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/json");
    const body = await res.json<{ error?: string }>();
    expect(typeof body.error).toBe("string");

    const rows = await notifications(bob.token);
    expect(rows).toHaveLength(1);
    expect(rows[0].entityId).toBe(pending.id);
  });

  test("allows only the target user to accept or decline a share", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const carol = await signUp("user", "Carol Other");
    const admin = await signUp("admin", "Admin User");
    const track = await createTrack(alice.token, "Math");
    const pending = await sharedTrack(alice.token, track.id, bob.userId);
    expect(pending.status).toBe("pending");

    const attempts: Array<[string, string, string]> = [
      ["owner accept", alice.token, "accept"],
      ["owner decline", alice.token, "decline"],
      ["third accept", carol.token, "accept"],
      ["third decline", carol.token, "decline"],
      ["admin accept", admin.token, "accept"],
      ["admin decline", admin.token, "decline"],
    ];

    for (const [label, token, action] of attempts) {
      const res =
        action === "accept"
          ? await acceptShare(token, pending.id)
          : await declineShare(token, pending.id);
      expect(res.status, label).toBe(404);
      expect(res.headers.get("content-type"), label).toContain(
        "application/json",
      );
    }

    const list = await listAssignments(bob.token);
    expect(list.assignments[0]).toMatchObject({
      id: pending.id,
      status: "pending",
      isActive: false,
    });
  });

  test("backfills accepted_at for existing assignment rows in the migration", async () => {
    const columns = await env.DB.prepare(
      "PRAGMA table_info(track_assignment)",
    ).all<{ name: string }>();
    expect(
      columns.results.some((column) => column.name === "accepted_at"),
      "track_assignment must have accepted_at",
    ).toBe(true);

    const queries = env.TEST_MIGRATIONS.flatMap((migration) =>
      migration.queries
        .filter(
          (sql) =>
            sql.includes("track_assignment") &&
            sql.includes("accepted_at") &&
            !sql.includes("CREATE TABLE"),
        )
        .map((sql) => sql),
    );
    expect(
      queries.some((sql) => sql.toUpperCase().includes("ALTER TABLE")),
      "migration must add accepted_at to track_assignment",
    ).toBe(true);
    expect(
      queries.some(
        (sql) =>
          sql.toUpperCase().includes("UPDATE") &&
          sql.toUpperCase().includes("CREATED_AT"),
      ),
      "migration must backfill accepted_at from created_at",
    ).toBe(true);

    const table = `track_assignment_legacy_${crypto.randomUUID().replaceAll("-", "")}`;
    await env.DB.prepare(
      `CREATE TABLE ${table} (` +
        "id text PRIMARY KEY NOT NULL, " +
        "user_id text NOT NULL, " +
        "track_id text NOT NULL, " +
        "is_active integer DEFAULT false NOT NULL, " +
        "created_at integer NOT NULL, " +
        "updated_at integer NOT NULL, " +
        "deleted_at integer)",
    ).run();
    try {
      await env.DB.prepare(
        `INSERT INTO ${table} (id, user_id, track_id, created_at, updated_at) ` +
          "VALUES ('live', 'u1', 't1', 100, 100)",
      ).run();
      await env.DB.prepare(
        `INSERT INTO ${table} (id, user_id, track_id, created_at, updated_at, deleted_at) ` +
          "VALUES ('deleted', 'u1', 't2', 200, 200, 300)",
      ).run();
      for (const sql of queries) {
        await env.DB.prepare(
          sql.replaceAll("track_assignment", table),
        ).run();
      }
      const live = await env.DB.prepare(
        `SELECT accepted_at AS acceptedAt FROM ${table} WHERE id = 'live'`,
      ).first<{ acceptedAt: number | null }>();
      const deleted = await env.DB.prepare(
        `SELECT accepted_at AS acceptedAt FROM ${table} WHERE id = 'deleted'`,
      ).first<{ acceptedAt: number | null }>();
      expect(live?.acceptedAt).toBe(100);
      expect(deleted?.acceptedAt).toBeNull();
    } finally {
      await env.DB.prepare(`DROP TABLE IF EXISTS ${table}`).run();
    }
  });

  test("creates request and result notifications for track shares", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const firstTrack = await createTrack(alice.token, "First");
    const secondTrack = await createTrack(alice.token, "Second");

    const first = await sharedTrack(alice.token, firstTrack.id, bob.userId);
    expect(first.status).toBe("pending");

    const initial = await notifications(bob.token);
    expect(initial).toHaveLength(1);
    expect(initial[0]).toMatchObject({
      type: "track_share_request",
      entityId: first.id,
      actorId: alice.userId,
      readAt: null,
    });
    expect(await notifications(alice.token)).toEqual([]);

    const accepted = await acceptedShare(bob.token, first.id);
    expect(accepted.status).toBe("accepted");
    const bobAfterAccept = await notifications(bob.token);
    expect(bobAfterAccept).toHaveLength(1);
    expect(bobAfterAccept[0].readAt).not.toBeNull();
    const aliceAfterAccept = await notifications(alice.token);
    expect(aliceAfterAccept).toHaveLength(1);
    expect(aliceAfterAccept[0]).toMatchObject({
      type: "track_share_request_accepted",
      entityId: first.id,
      actorId: bob.userId,
    });

    const second = await sharedTrack(alice.token, secondTrack.id, bob.userId);
    expect(second.status).toBe("pending");
    const afterSecond = await notifications(bob.token);
    expect(afterSecond).toHaveLength(2);
    expect(afterSecond.map((row) => row.entityId)).toContain(second.id);

    const removed = await removeShare(alice.token, secondTrack.id, second.id);
    expect(removed.status).toBe(204);
    const afterRemoval = await notifications(bob.token);
    expect(afterRemoval).toHaveLength(2);
    const secondRequest = afterRemoval.find((row) => row.entityId === second.id);
    expect(secondRequest).toBeDefined();
    expect(secondRequest?.readAt).not.toBeNull();
    const aliceAfterRemoval = await notifications(alice.token);
    expect(aliceAfterRemoval).toHaveLength(1);
    expect(aliceAfterRemoval[0].type).toBe("track_share_request_accepted");
  });

  test("documents assignment status updates and state in OpenAPI", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);

    type Schema = {
      properties?: Record<string, unknown>;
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
    const item = spec.paths["/api/v1/tracks/assignments/{id}"];
    expect(Object.keys(item ?? {})).toContain("patch");

    const schema = spec.components.schemas.TrackAssignment;
    expect(schema?.properties).toHaveProperty("status");
    expect(schema?.properties).toHaveProperty("acceptedAt");
  });
});
