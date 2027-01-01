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

// Shape of one row of the list response.
type UnitRow = Unit & { trackTitle: string | null };

// Shape of the list response.
type ListResponse = {
  units: UnitRow[];
  page: number;
  limit: number;
  total: number;
};

// Shape of one track in the API responses.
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

// Link one unit to one track through the unit update endpoint.
async function linkUnitToTrack(token: string, unitId: string, trackId: string) {
  const res = await app.request(
    authRequest(`/api/v1/units/${unitId}`, "PATCH", token, { trackId }),
    undefined,
    env,
  );
  expect(res.status, "PATCH /api/v1/units/:id must link the track").toBe(200);
}

describe("unit list track title", () => {
  test("returns trackTitle for a tracked unit and null for an untracked unit", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "List Track");
    const tracked = await createUnit(user.token, "Tracked Unit");
    const untracked = await createUnit(user.token, "Untracked Unit");
    await linkUnitToTrack(user.token, tracked.id, track.id);

    const res = await app.request(
      authRequest("/api/v1/units", "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<ListResponse>();
    const trackedRow = body.units.find((unit) => unit.id === tracked.id);
    expect(trackedRow?.trackId).toBe(track.id);
    expect(trackedRow?.trackTitle).toBe("List Track");
    const untrackedRow = body.units.find((unit) => unit.id === untracked.id);
    expect(untrackedRow?.trackId).toBeNull();
    expect(untrackedRow?.trackTitle).toBeNull();
  });

  test("returns a null trackTitle when the linked track is soft-deleted", async () => {
    const user = await signUp();
    const track = await createTrack(user.token, "Deleted List Track");
    const unit = await createUnit(user.token, "Deleted Track Unit");
    await linkUnitToTrack(user.token, unit.id, track.id);

    // Keep the unit link to check the left join filter on track.deleted_at.
    await env.DB.prepare("UPDATE track SET deleted_at = unixepoch() WHERE id = ?")
      .bind(track.id)
      .run();

    const res = await app.request(
      authRequest("/api/v1/units", "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<ListResponse>();
    const row = body.units.find((unitRow) => unitRow.id === unit.id);
    expect(row?.trackId).toBe(track.id);
    expect(row?.trackTitle).toBeNull();
  });
});
