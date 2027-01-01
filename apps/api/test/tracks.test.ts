import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

// Shape of a track in the API responses.
type Track = {
  id: string;
  title: string;
  userId: string;
  isPrimary: boolean;
  createdAt: string;
  updatedAt: string;
};

// Shape of one row of the list response.
type TrackRow = Track & { unitCount: number };

// Shape of the list response.
type ListResponse = {
  tracks: TrackRow[];
  page: number;
  limit: number;
  total: number;
};

// Shape of one unit row in the track units list.
type TrackUnit = {
  id: string;
  title: string;
  trackPosition: number;
};

// Shape of the track units list response.
type TrackUnitsResponse = { units: TrackUnit[] };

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

// Create one unit for the given user. Return the response body.
async function createUnit(token: string, title: string) {
  const res = await app.request(
    authRequest("/api/v1/units", "POST", token, { title }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/units must create the unit").toBe(201);
  return res.json<{ id: string }>();
}

// Link one unit to one track through the API.
async function addTrackUnit(token: string, trackId: string, unitId: string) {
  return app.request(
    authRequest(`/api/v1/tracks/${trackId}/units`, "POST", token, { unitId }),
    undefined,
    env,
  );
}

// Return the track_id column of one unit row.
async function getUnitTrackId(unitId: string) {
  const row = await env.DB.prepare(
    "SELECT track_id as trackId FROM unit WHERE id = ?",
  )
    .bind(unitId)
    .first<{ trackId: string | null }>();
  return row?.trackId ?? null;
}

describe("tracks", () => {
  test("rejects unauthenticated requests with 401", async () => {
    const id = crypto.randomUUID();
    const requests: Array<[string, string, unknown]> = [
      ["GET", "/api/v1/tracks", undefined],
      ["POST", "/api/v1/tracks", { title: "No auth" }],
      ["GET", `/api/v1/tracks/${id}`, undefined],
      ["PATCH", `/api/v1/tracks/${id}`, { title: "No auth" }],
      ["DELETE", `/api/v1/tracks/${id}`, undefined],
      ["GET", `/api/v1/tracks/${id}/units`, undefined],
      ["POST", `/api/v1/tracks/${id}/units`, { unitId: id }],
      ["PATCH", `/api/v1/tracks/${id}/units`, { unitIds: [id] }],
      ["DELETE", `/api/v1/tracks/${id}/units/${id}`, undefined],
    ];

    for (const [method, path, body] of requests) {
      const res = await app.request(jsonRequest(path, method, body), undefined, env);
      expect(res.status, `${method} ${path}`).toBe(401);
      // Every error body is JSON, so a client can always parse it.
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(await res.json()).toEqual({ error: "Unauthorized" });
    }
  });

  test("creates a track with isPrimary false", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest("/api/v1/tracks", "POST", user.token, { title: "My track" }),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<Track>();
    expect(body.id).toBeTruthy();
    expect(body.title).toBe("My track");
    expect(body.userId).toBe(user.userId);
    expect(body.isPrimary).toBe(false);
    // deleted_at is an internal column. The API must not expose it.
    expect(body).not.toHaveProperty("deletedAt");
  });

  test("rejects a create request with a title of 201 characters", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest("/api/v1/tracks", "POST", user.token, {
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
      authRequest("/api/v1/tracks", "POST", user.token, { title: "" }),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
  });

  test("lists only the active tracks of the user with unitCount", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const filled = await createTrack(alice.token, "Filled");
    const removed = await createTrack(alice.token, "Removed");
    const bobTrack = await createTrack(bob.token, "Bob track");
    const unit = await createUnit(alice.token, "Unit of the filled track");

    const addRes = await addTrackUnit(alice.token, filled.id, unit.id);
    expect(addRes.status).toBe(201);

    const deleteRes = await app.request(
      authRequest(`/api/v1/tracks/${removed.id}`, "DELETE", alice.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const res = await app.request(
      authRequest("/api/v1/tracks?order=asc", "GET", alice.token),
      undefined,
      env,
    );
    expect(res.status).toBe(200);
    const body = await res.json<ListResponse>();
    expect(body.tracks.map((track) => track.title)).toEqual(["Filled"]);
    expect(body.total).toBe(1);
    expect(body.tracks[0].unitCount).toBe(1);
    expect(
      body.tracks.every((track) => track.userId === alice.userId),
    ).toBe(true);
    expect(body.tracks.map((track) => track.id)).not.toContain(bobTrack.id);
  });

  test("paginates the list with a default limit of 10", async () => {
    const user = await signUp();
    for (let i = 1; i <= 12; i++) {
      await createTrack(user.token, `Track ${i}`);
    }

    const first = await app.request(
      authRequest("/api/v1/tracks", "GET", user.token),
      undefined,
      env,
    );
    expect(first.status).toBe(200);
    const firstBody = await first.json<ListResponse>();
    expect(firstBody.tracks).toHaveLength(10);
    expect(firstBody.page).toBe(1);
    expect(firstBody.limit).toBe(10);
    expect(firstBody.total).toBe(12);

    const second = await app.request(
      authRequest("/api/v1/tracks?page=2", "GET", user.token),
      undefined,
      env,
    );
    expect(second.status).toBe(200);
    const secondBody = await second.json<ListResponse>();
    expect(secondBody.tracks).toHaveLength(2);
    expect(secondBody.page).toBe(2);
    expect(secondBody.total).toBe(12);
  });

  test("rejects an invalid query value with 400", async () => {
    const user = await signUp();
    await createTrack(user.token, "My track");

    const cases = [
      "/api/v1/tracks?page=abc",
      "/api/v1/tracks?page=0",
      "/api/v1/tracks?limit=500",
      "/api/v1/tracks?order=foo",
    ];

    for (const path of cases) {
      const res = await app.request(authRequest(path, "GET", user.token), undefined, env);
      expect(res.status, path).toBe(400);
    }
  });

  test("returns an owned track by id", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "My track");

    const res = await app.request(
      authRequest(`/api/v1/tracks/${track.id}`, "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Track>();
    expect(body.id).toBe(track.id);
    expect(body.title).toBe("My track");
    expect(body.userId).toBe(user.userId);
    expect(body.isPrimary).toBe(false);
  });

  test("hides a foreign, unknown, or soft-deleted track with 404", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const aliceTrack = await createTrack(alice.token, "Alice track");
    const deleted = await createTrack(alice.token, "Deleted track");

    const deleteRes = await app.request(
      authRequest(`/api/v1/tracks/${deleted.id}`, "DELETE", alice.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const cases = [
      ["foreign", aliceTrack.id, bob.token],
      ["unknown", crypto.randomUUID(), alice.token],
      ["soft-deleted", deleted.id, alice.token],
    ] as const;

    for (const [label, id, token] of cases) {
      const res = await app.request(
        authRequest(`/api/v1/tracks/${id}`, "GET", token),
        undefined,
        env,
      );
      expect(res.status, label).toBe(404);
      expect(res.headers.get("content-type")).toContain("application/json");
    }
  });

  test("updates the title of an owned track", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "Old title");

    const res = await app.request(
      authRequest(`/api/v1/tracks/${track.id}`, "PATCH", user.token, {
        title: "New title",
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Track>();
    expect(body.id).toBe(track.id);
    expect(body.title).toBe("New title");
  });

  test("sets a track as primary and unsets the previous primary track", async () => {
    const user = await signUp();
    const first = await createTrack(user.token, "First");
    const second = await createTrack(user.token, "Second");

    const setFirst = await app.request(
      authRequest(`/api/v1/tracks/${first.id}`, "PATCH", user.token, {
        isPrimary: true,
      }),
      undefined,
      env,
    );
    expect(setFirst.status).toBe(200);
    expect(await setFirst.json<Track>()).toMatchObject({
      id: first.id,
      isPrimary: true,
    });

    const setSecond = await app.request(
      authRequest(`/api/v1/tracks/${second.id}`, "PATCH", user.token, {
        isPrimary: true,
      }),
      undefined,
      env,
    );
    expect(setSecond.status).toBe(200);
    expect(await setSecond.json<Track>()).toMatchObject({
      id: second.id,
      isPrimary: true,
    });

    const previous = await app.request(
      authRequest(`/api/v1/tracks/${first.id}`, "GET", user.token),
      undefined,
      env,
    );
    expect(previous.status).toBe(200);
    expect(await previous.json<Track>()).toMatchObject({
      id: first.id,
      isPrimary: false,
    });

    const list = await app.request(
      authRequest("/api/v1/tracks", "GET", user.token),
      undefined,
      env,
    );
    const listBody = await list.json<ListResponse>();
    expect(listBody.tracks.filter((track) => track.isPrimary)).toHaveLength(1);
  });

  test("keeps the primary track when the patch target is missing", async () => {
    const user = await signUp();
    const primary = await createTrack(user.token, "Primary");
    const deleted = await createTrack(user.token, "Deleted");

    const setRes = await app.request(
      authRequest(`/api/v1/tracks/${primary.id}`, "PATCH", user.token, {
        isPrimary: true,
      }),
      undefined,
      env,
    );
    expect(setRes.status).toBe(200);

    const deleteRes = await app.request(
      authRequest(`/api/v1/tracks/${deleted.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const cases = [
      ["unknown", crypto.randomUUID()],
      ["soft-deleted", deleted.id],
    ] as const;

    for (const [label, id] of cases) {
      const res = await app.request(
        authRequest(`/api/v1/tracks/${id}`, "PATCH", user.token, {
          isPrimary: true,
        }),
        undefined,
        env,
      );
      expect(res.status, label).toBe(404);

      // A failed patch must not unset the primary track.
      const check = await app.request(
        authRequest(`/api/v1/tracks/${primary.id}`, "GET", user.token),
        undefined,
        env,
      );
      expect(check.status, label).toBe(200);
      expect(await check.json<Track>()).toMatchObject({
        id: primary.id,
        isPrimary: true,
      });
    }
  });

  test("does not detach the units of a foreign track on a failed delete", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const track = await createTrack(alice.token, "Alice track");
    const unit = await createUnit(alice.token, "Alice unit");

    const addRes = await addTrackUnit(alice.token, track.id, unit.id);
    expect(addRes.status).toBe(201);

    const res = await app.request(
      authRequest(`/api/v1/tracks/${track.id}`, "DELETE", bob.token),
      undefined,
      env,
    );
    expect(res.status).toBe(404);

    // The failed delete keeps the unit of Alice linked to her track.
    expect(await getUnitTrackId(unit.id)).toBe(track.id);
  });

  test("soft-deletes a primary track and leaves no primary track", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "Primary track");

    const setRes = await app.request(
      authRequest(`/api/v1/tracks/${track.id}`, "PATCH", user.token, {
        isPrimary: true,
      }),
      undefined,
      env,
    );
    expect(setRes.status).toBe(200);

    const deleteRes = await app.request(
      authRequest(`/api/v1/tracks/${track.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const list = await app.request(
      authRequest("/api/v1/tracks", "GET", user.token),
      undefined,
      env,
    );
    expect(list.status).toBe(200);
    const body = await list.json<ListResponse>();
    expect(body.tracks).toHaveLength(0);
    expect(body.tracks.filter((row) => row.isPrimary)).toHaveLength(0);
  });

  test("soft-deletes a track, detaches its units, and keeps the units", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "Track to delete");
    const first = await createUnit(user.token, "First unit");
    const second = await createUnit(user.token, "Second unit");

    const firstAdd = await addTrackUnit(user.token, track.id, first.id);
    expect(firstAdd.status).toBe(201);
    const secondAdd = await addTrackUnit(user.token, track.id, second.id);
    expect(secondAdd.status).toBe(201);

    const deleteRes = await app.request(
      authRequest(`/api/v1/tracks/${track.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    // The units stay alive and detached from the deleted track.
    expect(await getUnitTrackId(first.id)).toBeNull();
    expect(await getUnitTrackId(second.id)).toBeNull();

    for (const unit of [first, second]) {
      const res = await app.request(
        authRequest(`/api/v1/units/${unit.id}`, "GET", user.token),
        undefined,
        env,
      );
      expect(res.status, unit.id).toBe(200);
    }
  });

  test("hides a mutation of a foreign track with 404", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const aliceTrack = await createTrack(alice.token, "Alice track");
    const bobUnit = await createUnit(bob.token, "Bob unit");

    const requests: Array<[string, string, unknown]> = [
      ["PATCH", `/api/v1/tracks/${aliceTrack.id}`, { title: "Bob title" }],
      ["DELETE", `/api/v1/tracks/${aliceTrack.id}`, undefined],
      [
        "POST",
        `/api/v1/tracks/${aliceTrack.id}/units`,
        { unitId: bobUnit.id },
      ],
      [
        "PATCH",
        `/api/v1/tracks/${aliceTrack.id}/units`,
        { unitIds: [bobUnit.id] },
      ],
      [
        "DELETE",
        `/api/v1/tracks/${aliceTrack.id}/units/${bobUnit.id}`,
        undefined,
      ],
    ];

    for (const [method, path, body] of requests) {
      const res = await app.request(
        authRequest(path, method, bob.token, body),
        undefined,
        env,
      );
      expect(res.status, `${method} ${path}`).toBe(404);
    }
  });

  test("adds an active unit of the user to the track", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "My track");
    const unit = await createUnit(user.token, "My unit");

    const res = await addTrackUnit(user.token, track.id, unit.id);

    expect(res.status).toBe(201);
    const body = await res.json<TrackUnit>();
    expect(body.id).toBe(unit.id);
    expect(body.trackPosition).toBe(1);

    // The unit link is visible in the track units list.
    const list = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/units`, "GET", user.token),
      undefined,
      env,
    );
    expect(list.status).toBe(200);
    const listBody = await list.json<TrackUnitsResponse>();
    expect(listBody.units.map((row) => row.id)).toEqual([unit.id]);
  });

  test("rejects a unit of another user with 404", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const aliceTrack = await createTrack(alice.token, "Alice track");
    const bobUnit = await createUnit(bob.token, "Bob unit");

    const res = await addTrackUnit(alice.token, aliceTrack.id, bobUnit.id);

    expect(res.status).toBe(404);
  });

  test("rejects an already linked unit with 409", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "My track");
    const unit = await createUnit(user.token, "My unit");

    const first = await addTrackUnit(user.token, track.id, unit.id);
    expect(first.status).toBe(201);

    const second = await addTrackUnit(user.token, track.id, unit.id);
    expect(second.status).toBe(409);
    expect(second.headers.get("content-type")).toContain("application/json");
  });

  test("lists the units of the track in the add order", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "My track");
    const first = await createUnit(user.token, "First unit");
    const second = await createUnit(user.token, "Second unit");
    const third = await createUnit(user.token, "Third unit");

    for (const unit of [first, second, third]) {
      const res = await addTrackUnit(user.token, track.id, unit.id);
      expect(res.status).toBe(201);
    }

    const res = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/units`, "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<TrackUnitsResponse>();
    expect(body.units.map((unit) => unit.id)).toEqual([
      first.id,
      second.id,
      third.id,
    ]);
  });

  test("reorders the units of the track", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "My track");
    const first = await createUnit(user.token, "First unit");
    const second = await createUnit(user.token, "Second unit");
    const third = await createUnit(user.token, "Third unit");

    for (const unit of [first, second, third]) {
      const res = await addTrackUnit(user.token, track.id, unit.id);
      expect(res.status).toBe(201);
    }

    const res = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/units`, "PATCH", user.token, {
        unitIds: [third.id, first.id, second.id],
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<TrackUnitsResponse>();
    expect(body.units.map((unit) => unit.id)).toEqual([
      third.id,
      first.id,
      second.id,
    ]);

    const list = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/units`, "GET", user.token),
      undefined,
      env,
    );
    expect(list.status).toBe(200);
    const listBody = await list.json<TrackUnitsResponse>();
    expect(listBody.units.map((unit) => unit.id)).toEqual([
      third.id,
      first.id,
      second.id,
    ]);
    expect(listBody.units.map((unit) => unit.trackPosition)).toEqual([1, 2, 3]);
  });

  test("rejects a reorder request with duplicate unit ids with 400", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "My track");
    const first = await createUnit(user.token, "First unit");
    const second = await createUnit(user.token, "Second unit");

    for (const unit of [first, second]) {
      const res = await addTrackUnit(user.token, track.id, unit.id);
      expect(res.status).toBe(201);
    }

    const res = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/units`, "PATCH", user.token, {
        unitIds: [second.id, first.id, second.id],
      }),
      undefined,
      env,
    );
    expect(res.status).toBe(400);

    // The rejected request changes no position.
    const list = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/units`, "GET", user.token),
      undefined,
      env,
    );
    expect(list.status).toBe(200);
    const body = await list.json<TrackUnitsResponse>();
    expect(body.units.map((unit) => unit.id)).toEqual([first.id, second.id]);
  });

  test("rejects a reorder request with more than 20 unit ids with 400", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "My track");
    const unitIds = Array.from({ length: 21 }, () => crypto.randomUUID());

    const res = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/units`, "PATCH", user.token, {
        unitIds,
      }),
      undefined,
      env,
    );
    expect(res.status).toBe(400);
  });

  test("removes a unit from the track and keeps the unit alive", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "My track");
    const keep = await createUnit(user.token, "Keep unit");
    const remove = await createUnit(user.token, "Remove unit");

    for (const unit of [keep, remove]) {
      const res = await addTrackUnit(user.token, track.id, unit.id);
      expect(res.status).toBe(201);
    }

    const res = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/units/${remove.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(res.status).toBe(204);

    const list = await app.request(
      authRequest(`/api/v1/tracks/${track.id}/units`, "GET", user.token),
      undefined,
      env,
    );
    expect(list.status).toBe(200);
    const listBody = await list.json<TrackUnitsResponse>();
    expect(listBody.units.map((unit) => unit.id)).toEqual([keep.id]);

    // The unit stays alive and detached.
    expect(await getUnitTrackId(remove.id)).toBeNull();
    const unitRes = await app.request(
      authRequest(`/api/v1/units/${remove.id}`, "GET", user.token),
      undefined,
      env,
    );
    expect(unitRes.status).toBe(200);
  });
});
