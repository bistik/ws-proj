import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

// Shape of a unit in the API responses.
type Unit = {
  id: string;
  title: string;
  userId: string;
  trackId: string | null;
  createdAt: string;
  updatedAt: string;
};

// Shape of one unit in the single-unit response.
type UnitWithTrack = Unit & { trackTitle: string | null };

// Shape of one track in the API responses.
type Track = {
  id: string;
  title: string;
};

// Shape of one unit row in the track units list.
type TrackUnit = {
  id: string;
  trackPosition: number;
};

// Shape of the track units list response.
type TrackUnitsResponse = { units: TrackUnit[] };

// Shape of one row of the list response.
type UnitRow = Unit & { worksheetCount: number };

// Shape of the list response.
type ListResponse = {
  units: UnitRow[];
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

// Create one unit for the given user. Return the response body.
async function createUnit(token: string, title: string) {
  const res = await app.request(
    authRequest("/api/v1/units", "POST", token, { title }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/units must create the unit").toBe(201);
  return res.json<Unit>();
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

// Return the ordered units of one track for the given user.
async function getTrackUnits(token: string, trackId: string) {
  const res = await app.request(
    authRequest(`/api/v1/tracks/${trackId}/units`, "GET", token),
    undefined,
    env,
  );
  expect(res.status, "GET /api/v1/tracks/:id/units must return the units").toBe(
    200,
  );
  return res.json<TrackUnitsResponse>();
}

// Create one worksheet for the given user. Return the response body.
async function createWorksheet(token: string, title: string) {
  const res = await app.request(
    authRequest("/api/v1/worksheets", "POST", token, { title }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/worksheets must create the worksheet").toBe(201);
  return res.json<{ id: string }>();
}

// Link one worksheet to one unit. The worksheets API does not serve
// the unit link, so the test writes the column directly.
async function linkWorksheet(unitId: string, worksheetId: string) {
  await env.DB.prepare("UPDATE worksheet SET unit_id = ? WHERE id = ?")
    .bind(unitId, worksheetId)
    .run();
}

// Return the unit_id column of one worksheet row.
async function getWorksheetUnitId(worksheetId: string) {
  const row = await env.DB.prepare(
    "SELECT unit_id as unitId FROM worksheet WHERE id = ?",
  )
    .bind(worksheetId)
    .first<{ unitId: string | null }>();
  return row?.unitId ?? null;
}

describe("units", () => {
  test("rejects unauthenticated requests with 401", async () => {
    const requests: Array<[string, string, unknown]> = [
      ["GET", "/api/v1/units", undefined],
      ["GET", "/api/v1/units/some-id", undefined],
      ["POST", "/api/v1/units", { title: "No auth" }],
      ["PATCH", "/api/v1/units/some-id", { title: "No auth" }],
      ["DELETE", "/api/v1/units/some-id", undefined],
    ];

    for (const [method, path, body] of requests) {
      const res = await app.request(jsonRequest(path, method, body), undefined, env);
      expect(res.status, `${method} ${path}`).toBe(401);
      // Every error body is JSON, so a client can always parse it.
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(await res.json()).toEqual({ error: "Unauthorized" });
    }
  });

  test("creates a unit for the authenticated user", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest("/api/v1/units", "POST", user.token, { title: "My unit" }),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<Unit>();
    expect(body.id).toBeTruthy();
    expect(body.title).toBe("My unit");
    expect(body.userId).toBe(user.userId);
    // deleted_at is an internal column. The API must not expose it.
    expect(body).not.toHaveProperty("deletedAt");
  });

  test("accepts a create request with a title of 200 characters", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest("/api/v1/units", "POST", user.token, {
        title: "x".repeat(200),
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<Unit>();
    expect(body.title).toHaveLength(200);
  });

  test("rejects a create request with a title of 201 characters", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest("/api/v1/units", "POST", user.token, {
        title: "x".repeat(201),
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
  });

  test("rejects a create request with an empty title", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest("/api/v1/units", "POST", user.token, { title: "" }),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
  });

  test("trims the title on create", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest("/api/v1/units", "POST", user.token, {
        title: "  My unit  ",
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<Unit>();
    expect(body.title).toBe("My unit");
  });

  test("lists only the units of the user in the requested order", async () => {
    const alice = await signUp();
    const bob = await signUp();
    await createUnit(alice.token, "First");
    await createUnit(alice.token, "Second");
    await createUnit(bob.token, "Bob unit");

    const asc = await app.request(
      authRequest("/api/v1/units?order=asc", "GET", alice.token),
      undefined,
      env,
    );
    expect(asc.status).toBe(200);
    const ascBody = await asc.json<ListResponse>();
    expect(ascBody.units.map((unit) => unit.title)).toEqual(["First", "Second"]);
    expect(
      ascBody.units.every((unit) => unit.userId === alice.userId),
    ).toBe(true);

    const desc = await app.request(
      authRequest("/api/v1/units?order=desc", "GET", alice.token),
      undefined,
      env,
    );
    expect(desc.status).toBe(200);
    const descBody = await desc.json<ListResponse>();
    expect(descBody.units.map((unit) => unit.title)).toEqual(["Second", "First"]);
  });

  test("counts the active worksheets of each unit in the list", async () => {
    const user = await signUp();
    const filled = await createUnit(user.token, "Filled unit");
    const empty = await createUnit(user.token, "Empty unit");
    const keep = await createWorksheet(user.token, "Keep");
    const remove = await createWorksheet(user.token, "Remove");
    await linkWorksheet(filled.id, keep.id);
    await linkWorksheet(filled.id, remove.id);

    // A soft-deleted worksheet does not count.
    const deleteRes = await app.request(
      authRequest(`/api/v1/worksheets/${remove.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const res = await app.request(
      authRequest("/api/v1/units", "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<ListResponse>();
    const filledRow = body.units.find((unit) => unit.id === filled.id);
    expect(filledRow?.worksheetCount).toBe(1);
    const emptyRow = body.units.find((unit) => unit.id === empty.id);
    expect(emptyRow?.worksheetCount).toBe(0);
  });

  test("paginates the list with a default limit of 10", async () => {
    const user = await signUp();
    for (let i = 1; i <= 12; i++) {
      await createUnit(user.token, `Unit ${i}`);
    }

    const first = await app.request(
      authRequest("/api/v1/units", "GET", user.token),
      undefined,
      env,
    );
    expect(first.status).toBe(200);
    const firstBody = await first.json<ListResponse>();
    expect(firstBody.units).toHaveLength(10);
    expect(firstBody.page).toBe(1);
    expect(firstBody.limit).toBe(10);
    expect(firstBody.total).toBe(12);

    const second = await app.request(
      authRequest("/api/v1/units?page=2", "GET", user.token),
      undefined,
      env,
    );
    expect(second.status).toBe(200);
    const secondBody = await second.json<ListResponse>();
    expect(secondBody.units).toHaveLength(2);
    expect(secondBody.page).toBe(2);
    expect(secondBody.total).toBe(12);
  });

  test("rejects an invalid query value with 400", async () => {
    const user = await signUp();
    await createUnit(user.token, "My unit");

    const cases = [
      "/api/v1/units?page=abc",
      "/api/v1/units?page=0",
      "/api/v1/units?limit=500",
      "/api/v1/units?order=foo",
    ];

    for (const path of cases) {
      const res = await app.request(authRequest(path, "GET", user.token), undefined, env);
      expect(res.status, path).toBe(400);
    }
  });

  test("returns an owned unit by id", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");

    const res = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<UnitWithTrack>();
    expect(body.id).toBe(unit.id);
    expect(body.title).toBe("My unit");
    expect(body.userId).toBe(user.userId);
    expect(body.trackTitle).toBeNull();
  });

  test("returns the track title with an owned unit", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "My track");
    const unit = await createUnit(user.token, "My unit");
    const linkRes = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "PATCH", user.token, {
        trackId: track.id,
      }),
      undefined,
      env,
    );
    expect(linkRes.status).toBe(200);

    const res = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<UnitWithTrack>();
    expect(body.trackId).toBe(track.id);
    expect(body.trackTitle).toBe("My track");
  });

  test("returns a null track title when the linked track is soft-deleted", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "Deleted track");
    const unit = await createUnit(user.token, "My unit");
    const linkRes = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "PATCH", user.token, {
        trackId: track.id,
      }),
      undefined,
      env,
    );
    expect(linkRes.status).toBe(200);

    // Keep the unit link to check the left join filter on track.deleted_at.
    await env.DB.prepare("UPDATE track SET deleted_at = unixepoch() WHERE id = ?")
      .bind(track.id)
      .run();

    const res = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<UnitWithTrack>();
    expect(body.id).toBe(unit.id);
    expect(body.trackTitle).toBeNull();
  });

  test("hides a unit of a different user with 404", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const unit = await createUnit(alice.token, "Alice unit");

    const res = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "GET", bob.token),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/json");
  });

  test("updates the title of an owned unit", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "Old title");

    const res = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "PATCH", user.token, {
        title: "New title",
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Unit>();
    expect(body.id).toBe(unit.id);
    expect(body.title).toBe("New title");
  });

  test("rejects an update without a field or with an empty title", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");

    const cases: unknown[] = [{}, { title: "" }];

    for (const body of cases) {
      const res = await app.request(
        authRequest(`/api/v1/units/${unit.id}`, "PATCH", user.token, body),
        undefined,
        env,
      );
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  test("rejects an update with an unknown, deleted, or foreign track with 400", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const unit = await createUnit(alice.token, "Alice unit");
    const deletedTrack = await createTrack(alice.token, "Deleted track");
    const deleteRes = await app.request(
      authRequest(`/api/v1/tracks/${deletedTrack.id}`, "DELETE", alice.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);
    const foreignTrack = await createTrack(bob.token, "Bob track");

    const cases = [
      crypto.randomUUID(),
      deletedTrack.id,
      foreignTrack.id,
    ];

    for (const trackId of cases) {
      const res = await app.request(
        authRequest(`/api/v1/units/${unit.id}`, "PATCH", alice.token, {
          trackId,
        }),
        undefined,
        env,
      );
      expect(res.status, trackId).toBe(400);
      expect(res.headers.get("content-type")).toContain("application/json");
    }
  });

  test("links a unit to a track and appends it at the end", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "My track");
    const first = await createUnit(user.token, "First unit");
    const second = await createUnit(user.token, "Second unit");

    for (const unit of [first, second]) {
      const res = await app.request(
        authRequest(`/api/v1/units/${unit.id}`, "PATCH", user.token, {
          trackId: track.id,
        }),
        undefined,
        env,
      );
      expect(res.status).toBe(200);
      const body = await res.json<Unit>();
      expect(body.trackId).toBe(track.id);
    }

    const body = await getTrackUnits(user.token, track.id);
    expect(body.units.map((unit) => unit.id)).toEqual([first.id, second.id]);
    expect(body.units.map((unit) => unit.trackPosition)).toEqual([1, 2]);
  });

  test("moves a unit from one track to the end of another track", async () => {
    const user = await signUp();
    const sourceTrack = await createTrack(user.token, "Source track");
    const targetTrack = await createTrack(user.token, "Target track");
    const moved = await createUnit(user.token, "Moved unit");
    const resident = await createUnit(user.token, "Resident unit");

    const firstRes = await app.request(
      authRequest(`/api/v1/units/${moved.id}`, "PATCH", user.token, {
        trackId: sourceTrack.id,
      }),
      undefined,
      env,
    );
    expect(firstRes.status).toBe(200);
    const secondRes = await app.request(
      authRequest(`/api/v1/units/${resident.id}`, "PATCH", user.token, {
        trackId: targetTrack.id,
      }),
      undefined,
      env,
    );
    expect(secondRes.status).toBe(200);

    const moveRes = await app.request(
      authRequest(`/api/v1/units/${moved.id}`, "PATCH", user.token, {
        trackId: targetTrack.id,
      }),
      undefined,
      env,
    );
    expect(moveRes.status).toBe(200);
    const movedBody = await moveRes.json<Unit>();
    expect(movedBody.trackId).toBe(targetTrack.id);

    const sourceBody = await getTrackUnits(user.token, sourceTrack.id);
    expect(sourceBody.units).toEqual([]);
    const targetBody = await getTrackUnits(user.token, targetTrack.id);
    expect(targetBody.units.map((unit) => unit.id)).toEqual([
      resident.id,
      moved.id,
    ]);
    expect(targetBody.units.map((unit) => unit.trackPosition)).toEqual([1, 2]);
  });

  test("keeps the track position when the update sends the same trackId", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "My track");
    const first = await createUnit(user.token, "First unit");
    const second = await createUnit(user.token, "Second unit");

    for (const unit of [first, second]) {
      const res = await app.request(
        authRequest(`/api/v1/units/${unit.id}`, "PATCH", user.token, {
          trackId: track.id,
        }),
        undefined,
        env,
      );
      expect(res.status).toBe(200);
    }

    const sameRes = await app.request(
      authRequest(`/api/v1/units/${first.id}`, "PATCH", user.token, {
        trackId: track.id,
      }),
      undefined,
      env,
    );
    expect(sameRes.status).toBe(200);

    const body = await getTrackUnits(user.token, track.id);
    expect(body.units.map((unit) => unit.id)).toEqual([first.id, second.id]);
    expect(body.units.map((unit) => unit.trackPosition)).toEqual([1, 2]);
  });

  test("clears the track link and the position with a null trackId", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "My track");
    const unit = await createUnit(user.token, "My unit");
    const linkRes = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "PATCH", user.token, {
        trackId: track.id,
      }),
      undefined,
      env,
    );
    expect(linkRes.status).toBe(200);

    const res = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "PATCH", user.token, {
        trackId: null,
      }),
      undefined,
      env,
    );
    expect(res.status).toBe(200);
    const body = await res.json<Unit>();
    expect(body.trackId).toBeNull();

    const row = await env.DB.prepare(
      "SELECT track_position as trackPosition FROM unit WHERE id = ?",
    )
      .bind(unit.id)
      .first<{ trackPosition: number | null }>();
    expect(row?.trackPosition).toBeNull();
    const trackBody = await getTrackUnits(user.token, track.id);
    expect(trackBody.units).toEqual([]);
  });

  test("returns 404 for a missing unit with an invalid trackId", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest(
        `/api/v1/units/${crypto.randomUUID()}`,
        "PATCH",
        user.token,
        { trackId: crypto.randomUUID() },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
  });

  test("hides an update of a unit of a different user with 404", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const unit = await createUnit(alice.token, "Alice unit");

    const res = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "PATCH", bob.token, {
        title: "Bob title",
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
  });

  test("deletes an owned unit and the list no longer shows it", async () => {
    const user = await signUp();
    const keep = await createUnit(user.token, "Keep");
    const remove = await createUnit(user.token, "Remove");

    const res = await app.request(
      authRequest(`/api/v1/units/${remove.id}`, "DELETE", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(204);

    const list = await app.request(
      authRequest("/api/v1/units", "GET", user.token),
      undefined,
      env,
    );
    expect(list.status).toBe(200);
    const listBody = await list.json<ListResponse>();
    expect(listBody.units).toHaveLength(1);
    expect(listBody.units[0].id).toBe(keep.id);
  });

  test("answers 404 on a second delete of the same unit", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "To delete");

    const first = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(first.status).toBe(204);

    const second = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(second.status).toBe(404);
  });

  test("hides a soft-deleted unit from the view", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "To delete");

    const deleteRes = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const res = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
  });

  test("keeps the worksheet unit link after the unit delete", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "To delete");
    const worksheet = await createWorksheet(user.token, "Linked worksheet");
    await linkWorksheet(unit.id, worksheet.id);

    const deleteRes = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    // The soft delete keeps unit_id, so a future restore stays possible.
    expect(await getWorksheetUnitId(worksheet.id)).toBe(unit.id);
  });

  test("hides a delete of a unit of a different user with 404", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const unit = await createUnit(alice.token, "Alice unit");

    const res = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "DELETE", bob.token),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
  });
});
