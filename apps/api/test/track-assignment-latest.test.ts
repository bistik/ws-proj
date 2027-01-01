import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

type Track = { id: string; title: string };

type Unit = { id: string; title: string };

type Worksheet = { id: string; title: string };

type Assignment = { id: string; trackId: string };

type OutlineWorksheet = { id: string; title: string; isDone: boolean };

type OutlineUnit = {
  id: string;
  title: string;
  worksheets: OutlineWorksheet[];
};

type TrackOutline = {
  trackId: string;
  trackTitle: string;
  units: OutlineUnit[];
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

// Create one track. Return the response body.
async function createTrack(token: string, title: string) {
  const res = await app.request(
    authRequest("/api/v1/tracks", "POST", token, { title }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/tracks must create the track").toBe(201);
  return res.json<Track>();
}

// Create one unit. Return the response body.
async function createUnit(token: string, title: string) {
  const res = await app.request(
    authRequest("/api/v1/units", "POST", token, { title }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/units must create the unit").toBe(201);
  return res.json<Unit>();
}

// Link one unit to one track.
async function linkUnit(token: string, trackId: string, unitId: string) {
  const res = await app.request(
    authRequest(`/api/v1/tracks/${trackId}/units`, "POST", token, { unitId }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/tracks/:id/units must link the unit").toBe(
    201,
  );
}

// Reorder the units of one track.
async function reorderUnits(token: string, trackId: string, unitIds: string[]) {
  const res = await app.request(
    authRequest(`/api/v1/tracks/${trackId}/units`, "PATCH", token, {
      unitIds,
    }),
    undefined,
    env,
  );
  expect(res.status, "PATCH /api/v1/tracks/:id/units must reorder").toBe(200);
}

// Create one worksheet linked to a unit. Return the response body.
async function createWorksheet(token: string, title: string, unitId: string) {
  const res = await app.request(
    authRequest("/api/v1/worksheets", "POST", token, { title, unitId }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/worksheets must create the worksheet").toBe(
    201,
  );
  return res.json<Worksheet>();
}

// Create one assignment. Return the response body.
async function createAssignment(token: string, trackId: string) {
  const res = await app.request(
    authRequest("/api/v1/tracks/assignments", "POST", token, { trackId }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/tracks/assignments must create").toBe(201);
  return res.json<Assignment>();
}

// Set or clear the current flag of one assignment.
async function setAssignmentCurrent(
  token: string,
  id: string,
  isActive: boolean,
) {
  const res = await app.request(
    authRequest(`/api/v1/tracks/assignments/${id}`, "PATCH", token, {
      isActive,
    }),
    undefined,
    env,
  );
  expect(res.status, "PATCH /api/v1/tracks/assignments/:id must update").toBe(
    200,
  );
}

// Soft delete one assignment.
async function deleteAssignment(token: string, id: string) {
  const res = await app.request(
    authRequest(`/api/v1/tracks/assignments/${id}`, "DELETE", token),
    undefined,
    env,
  );
  expect(res.status, "DELETE /api/v1/tracks/assignments/:id must delete").toBe(
    204,
  );
}

// Soft delete one worksheet.
async function deleteWorksheet(token: string, id: string) {
  const res = await app.request(
    authRequest(`/api/v1/worksheets/${id}`, "DELETE", token),
    undefined,
    env,
  );
  expect(res.status, "DELETE /api/v1/worksheets/:id must delete").toBe(204);
}

// Set the created_at value of one assignment row, in Unix seconds.
async function setAssignmentCreatedAt(id: string, seconds: number) {
  await env.DB.prepare(
    "UPDATE track_assignment SET created_at = ? WHERE id = ?",
  )
    .bind(seconds, id)
    .run();
}

// Set the created_at value of one worksheet row, in Unix seconds.
async function setWorksheetCreatedAt(id: string, seconds: number) {
  await env.DB.prepare("UPDATE worksheet SET created_at = ? WHERE id = ?")
    .bind(seconds, id)
    .run();
}

// Request the latest track outline for the given bearer token.
function getLatest(token: string) {
  return app.request(
    authRequest("/api/v1/tracks/assignments/latest", "GET", token),
    undefined,
    env,
  );
}

describe("GET /api/v1/tracks/assignments/latest", () => {
  test("rejects a request without a session with 401 JSON", async () => {
    const res = await app.request(
      jsonRequest("/api/v1/tracks/assignments/latest", "GET"),
      undefined,
      env,
    );

    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  test("returns the latest outline with ordered units and position worksheets", async () => {
    const user = await signUp();
    const emptyTrack = await createTrack(user.token, "Empty track");
    const outlineTrack = await createTrack(user.token, "Outline track");
    const unitSecond = await createUnit(user.token, "Second unit");
    const unitFirst = await createUnit(user.token, "First unit");

    await linkUnit(user.token, outlineTrack.id, unitSecond.id);
    await linkUnit(user.token, outlineTrack.id, unitFirst.id);
    await reorderUnits(user.token, outlineTrack.id, [
      unitFirst.id,
      unitSecond.id,
    ]);

    const firstSheet = await createWorksheet(
      user.token,
      "First sheet",
      unitFirst.id,
    );
    const secondSheet = await createWorksheet(
      user.token,
      "Second sheet",
      unitFirst.id,
    );
    await setWorksheetCreatedAt(firstSheet.id, 100);
    await setWorksheetCreatedAt(secondSheet.id, 200);

    const emptyAssignment = await createAssignment(user.token, emptyTrack.id);
    const outlineAssignment = await createAssignment(
      user.token,
      outlineTrack.id,
    );
    await setAssignmentCreatedAt(emptyAssignment.id, 100);
    await setAssignmentCreatedAt(outlineAssignment.id, 200);

    const res = await getLatest(user.token);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    const body = await res.json<TrackOutline>();
    expect(body.trackId).toBe(outlineTrack.id);
    expect(body.trackTitle).toBe("Outline track");
    expect(body.units.map((unit) => unit.id)).toEqual([
      unitFirst.id,
      unitSecond.id,
    ]);
    expect(body.units[0].worksheets.map((sheet) => sheet.id)).toEqual([
      firstSheet.id,
      secondSheet.id,
    ]);
    expect(body.units[1].worksheets).toEqual([]);

    await deleteAssignment(user.token, outlineAssignment.id);
    const emptyRes = await getLatest(user.token);
    expect(emptyRes.status).toBe(200);
    const emptyBody = await emptyRes.json<TrackOutline>();
    expect(emptyBody.trackId).toBe(emptyTrack.id);
    expect(emptyBody.trackTitle).toBe("Empty track");
    expect(emptyBody.units).toEqual([]);
  });

  test("falls back to the newest assignment when no row is current", async () => {
    const user = await signUp();
    const trackFirst = await createTrack(user.token, "First");
    const trackSecond = await createTrack(user.token, "Second");
    const trackOld = await createTrack(user.token, "Old");
    const first = await createAssignment(user.token, trackFirst.id);
    const second = await createAssignment(user.token, trackSecond.id);
    const old = await createAssignment(user.token, trackOld.id);
    await setAssignmentCurrent(user.token, old.id, false);

    await setAssignmentCreatedAt(first.id, 200);
    await setAssignmentCreatedAt(second.id, 200);
    await setAssignmentCreatedAt(old.id, 100);

    const res = await getLatest(user.token);
    expect(res.status).toBe(200);
    const body = await res.json<TrackOutline>();
    expect(body.trackId).toBe(trackSecond.id);
  });

  test("returns the selected current track instead of the newest assignment", async () => {
    const user = await signUp();
    const currentTrack = await createTrack(user.token, "Current");
    const newerTrack = await createTrack(user.token, "Newer");
    const current = await createAssignment(user.token, currentTrack.id);
    const newer = await createAssignment(user.token, newerTrack.id);
    await setAssignmentCurrent(user.token, current.id, true);
    await setAssignmentCreatedAt(current.id, 100);
    await setAssignmentCreatedAt(newer.id, 200);

    const res = await getLatest(user.token);
    expect(res.status).toBe(200);
    const body = await res.json<TrackOutline>();
    expect(body.trackId).toBe(currentTrack.id);
    expect(body.trackTitle).toBe("Current");
  });

  test("excludes soft-deleted assignments, tracks, units, and worksheets", async () => {
    const user = await signUp();
    const keepTrack = await createTrack(user.token, "Keep track");
    const deletedAssignmentTrack = await createTrack(
      user.token,
      "Deleted assignment track",
    );
    const deletedTrack = await createTrack(user.token, "Deleted track");

    const keepAssignment = await createAssignment(user.token, keepTrack.id);
    const deletedAssignment = await createAssignment(
      user.token,
      deletedAssignmentTrack.id,
    );
    const deletedTrackAssignment = await createAssignment(
      user.token,
      deletedTrack.id,
    );
    await setAssignmentCreatedAt(keepAssignment.id, 100);
    await setAssignmentCreatedAt(deletedAssignment.id, 200);
    await setAssignmentCreatedAt(deletedTrackAssignment.id, 300);

    await deleteAssignment(user.token, deletedAssignment.id);
    await env.DB.prepare(
      "UPDATE track SET deleted_at = unixepoch() WHERE id = ?",
    )
      .bind(deletedTrack.id)
      .run();

    const activeUnit = await createUnit(user.token, "Active unit");
    const deletedUnit = await createUnit(user.token, "Deleted unit");
    await linkUnit(user.token, keepTrack.id, activeUnit.id);
    await linkUnit(user.token, keepTrack.id, deletedUnit.id);
    await env.DB.prepare(
      "UPDATE unit SET deleted_at = unixepoch() WHERE id = ?",
    )
      .bind(deletedUnit.id)
      .run();

    const activeSheet = await createWorksheet(
      user.token,
      "Active sheet",
      activeUnit.id,
    );
    const deletedSheet = await createWorksheet(
      user.token,
      "Deleted sheet",
      activeUnit.id,
    );
    await deleteWorksheet(user.token, deletedSheet.id);

    const res = await getLatest(user.token);
    expect(res.status).toBe(200);
    const body = await res.json<TrackOutline>();
    expect(body.trackId).toBe(keepTrack.id);
    expect(body.units.map((unit) => unit.id)).toEqual([activeUnit.id]);
    expect(body.units[0].worksheets.map((sheet) => sheet.id)).toEqual([
      activeSheet.id,
    ]);
  });

  test("answers 404 when the user has no valid assignment", async () => {
    const user = await signUp();

    const res = await getLatest(user.token);

    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({
      error: "Track assignment not found",
    });
  });

  test("does not return another user's assignment", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const aliceTrack = await createTrack(alice.token, "Alice track");
    const bobTrack = await createTrack(bob.token, "Bob track");
    const aliceAssignment = await createAssignment(alice.token, aliceTrack.id);
    const bobAssignment = await createAssignment(bob.token, bobTrack.id);
    await setAssignmentCreatedAt(aliceAssignment.id, 100);
    await setAssignmentCreatedAt(bobAssignment.id, 200);

    const res = await getLatest(alice.token);
    expect(res.status).toBe(200);
    const body = await res.json<TrackOutline>();
    expect(body.trackId).toBe(aliceTrack.id);
    expect(body.trackTitle).toBe("Alice track");
  });

  test("returns units and worksheets of a track owned by another user", async () => {
    const alice = await signUp();
    const bob = await signUp();
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Alice track");
    const unit = await createUnit(alice.token, "Alice unit");
    await linkUnit(alice.token, track.id, unit.id);
    const sheet = await createWorksheet(
      alice.token,
      "Alice sheet",
      unit.id,
    );

    const assignRes = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/assignments`, "POST", alice.token, {
        userId: bob.userId,
      }),
      undefined,
      env,
    );
    expect(assignRes.status).toBe(201);
    const assignment = await assignRes.json<{ id: string }>();
    const acceptRes = await app.request(
      authRequest(
        `/api/v1/tracks/assignments/${assignment.id}`,
        "PATCH",
        bob.token,
        { status: "accepted" },
      ),
      undefined,
      env,
    );
    expect(acceptRes.status).toBe(200);

    const res = await getLatest(bob.token);
    expect(res.status).toBe(200);
    const body = await res.json<TrackOutline>();
    expect(body.trackId).toBe(track.id);
    expect(body.trackTitle).toBe("Alice track");
    expect(body.units).toHaveLength(1);
    expect(body.units[0]).toMatchObject({
      id: unit.id,
      title: "Alice unit",
    });
    expect(body.units[0].worksheets).toHaveLength(1);
    expect(body.units[0].worksheets[0]).toMatchObject({
      id: sheet.id,
      title: "Alice sheet",
    });
  });

  test("routes latest to the outline endpoint, not the get-by-id endpoint", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "Math");
    await createAssignment(user.token, track.id);

    const res = await getLatest(user.token);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    const body = await res.json<Record<string, unknown>>();
    expect(Object.keys(body).sort()).toEqual([
      "trackId",
      "trackTitle",
      "units",
    ]);
    expect(body.trackId).toBe(track.id);
  });

  test("omits internal fields from the outline response", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "Math");
    const unit = await createUnit(user.token, "Algebra");
    await linkUnit(user.token, track.id, unit.id);
    const sheet = await createWorksheet(user.token, "Sheet 1", unit.id);
    await createAssignment(user.token, track.id);

    const res = await getLatest(user.token);
    expect(res.status).toBe(200);
    const body = await res.json<Record<string, unknown>>();

    expect(Object.keys(body).sort()).toEqual([
      "trackId",
      "trackTitle",
      "units",
    ]);
    expect(body.trackTitle).toBe("Math");
    const units = body.units as Array<Record<string, unknown>>;
    expect(Object.keys(units[0]).sort()).toEqual([
      "id",
      "title",
      "worksheets",
    ]);
    expect(units[0].id).toBe(unit.id);
    expect(units[0].title).toBe("Algebra");
    const worksheets = units[0].worksheets as Array<Record<string, unknown>>;
    expect(Object.keys(worksheets[0]).sort()).toEqual([
      "id",
      "isDone",
      "title",
    ]);
    expect(worksheets[0].id).toBe(sheet.id);
    expect(worksheets[0].title).toBe("Sheet 1");
    expect(worksheets[0].isDone).toBe(false);
  });

  test("documents the latest path and outline schemas in OpenAPI", async () => {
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
          {
            tags?: string[];
            description?: string;
            security?: Array<Record<string, string[]>>;
          }
        >
      >;
      components: { schemas: Record<string, unknown> };
    }>();

    const latest = spec.paths["/api/v1/tracks/assignments/latest"];
    expect(latest).toBeDefined();
    expect(Object.keys(latest)).toEqual(["get"]);
    expect(latest.get.tags).toEqual(["tracks"]);
    expect(latest.get.description?.toLowerCase()).toContain("current");
    expect(latest.get.security).toEqual(
      expect.arrayContaining([{ bearerAuth: [] }, { cookieAuth: [] }]),
    );
    expect(Object.keys(spec.components.schemas)).toEqual(
      expect.arrayContaining([
        "TrackOutline",
        "TrackOutlineUnit",
        "TrackOutlineWorksheet",
      ]),
    );
  });
});
