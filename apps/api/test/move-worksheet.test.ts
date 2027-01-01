import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

// Shape of a worksheet in the API responses.
type Worksheet = {
  id: string;
  title: string;
  userId: string;
  isPublished: boolean;
  unitId: string | null;
  position: number | null;
  createdAt: string;
  updatedAt: string;
};

// Shape of a unit in the API responses.
type Unit = {
  id: string;
  title: string;
};

// Shape of the list response.
type ListResponse = {
  worksheets: Worksheet[];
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

// Create one unit for the given user.
async function createUnit(token: string, title: string) {
  const res = await app.request(
    authRequest("/api/v1/units", "POST", token, { title }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/units must create the unit").toBe(201);
  return res.json<Unit>();
}

// Create one worksheet for the given user and optional unit.
async function createWorksheet(token: string, title: string, unitId?: string) {
  const res = await app.request(
    authRequest(
      "/api/v1/worksheets",
      "POST",
      token,
      unitId === undefined ? { title } : { title, unitId },
    ),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/worksheets must create the worksheet").toBe(
    201,
  );
  return res.json<Worksheet>();
}

// Read one worksheet of the given user.
async function getWorksheet(token: string, worksheetId: string) {
  const res = await app.request(
    authRequest(`/api/v1/worksheets/${worksheetId}`, "GET", token),
    undefined,
    env,
  );
  expect(res.status, "GET /api/v1/worksheets/{id} must return 200").toBe(200);
  return res.json<Worksheet>();
}

// Soft delete one worksheet of the given user.
async function deleteWorksheet(token: string, worksheetId: string) {
  const res = await app.request(
    authRequest(`/api/v1/worksheets/${worksheetId}`, "DELETE", token),
    undefined,
    env,
  );
  expect(res.status, "DELETE /api/v1/worksheets/{id} must delete").toBe(204);
}

// Publish one worksheet.
async function setPublished(token: string, worksheetId: string) {
  const res = await app.request(
    authRequest(`/api/v1/worksheets/${worksheetId}`, "PATCH", token, {
      isPublished: true,
    }),
    undefined,
    env,
  );
  expect(res.status, "PATCH /api/v1/worksheets/{id} must publish").toBe(200);
}

// Build the move endpoint path for one worksheet.
function movePath(worksheetId: string) {
  return `/api/v1/worksheets/${worksheetId}/move`;
}

// Send one move request with a bearer token.
function moveRequest(
  token: string,
  worksheetId: string,
  body: unknown,
) {
  return app.request(
    authRequest(movePath(worksheetId), "PATCH", token, body),
    undefined,
    env,
  );
}

// List the worksheets of one unit in position order.
async function listOrderedByPosition(token: string, unitId: string) {
  const res = await app.request(
    authRequest(
      `/api/v1/worksheets?unitId=${unitId}&order=position`,
      "GET",
      token,
    ),
    undefined,
    env,
  );
  expect(
    res.status,
    "GET /api/v1/worksheets?unitId=...&order=position must answer 200",
  ).toBe(200);
  return (await res.json<ListResponse>()).worksheets;
}

// Read the active positions of one unit in ascending order.
async function activePositions(unitId: string) {
  const { results } = await env.DB.prepare(
    "SELECT position FROM worksheet " +
      "WHERE unit_id = ? AND deleted_at IS NULL ORDER BY position",
  )
    .bind(unitId)
    .all<{ position: number }>();
  return results.map((row) => row.position);
}

describe("move worksheet", () => {
  test("Moves a worksheet down and swaps it with the next active worksheet", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const first = await createWorksheet(user.token, "First", unit.id);
    const second = await createWorksheet(user.token, "Second", unit.id);
    const third = await createWorksheet(user.token, "Third", unit.id);

    const res = await moveRequest(user.token, first.id, { direction: "down" });

    expect(res.status).toBe(200);
    const moved = await res.json<Worksheet>();
    expect(moved.id).toBe(first.id);
    expect(moved.title).toBe("First");
    expect(moved.unitId).toBe(unit.id);
    expect(moved.position).toBe(2);

    const list = await listOrderedByPosition(user.token, unit.id);
    expect(list.map((worksheet) => worksheet.id)).toEqual([
      second.id,
      first.id,
      third.id,
    ]);
    expect(list.map((worksheet) => worksheet.position)).toEqual([1, 2, 3]);
  });

  test("Moves a worksheet up and swaps it with the previous active worksheet", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const first = await createWorksheet(user.token, "First", unit.id);
    const second = await createWorksheet(user.token, "Second", unit.id);
    const third = await createWorksheet(user.token, "Third", unit.id);

    const res = await moveRequest(user.token, third.id, { direction: "up" });

    expect(res.status).toBe(200);
    const moved = await res.json<Worksheet>();
    expect(moved.id).toBe(third.id);
    expect(moved.position).toBe(2);

    const list = await listOrderedByPosition(user.token, unit.id);
    expect(list.map((worksheet) => worksheet.id)).toEqual([
      first.id,
      third.id,
      second.id,
    ]);
    expect(list.map((worksheet) => worksheet.position)).toEqual([1, 2, 3]);
  });

  test("Rejects an upward move of the first worksheet and changes no row", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const first = await createWorksheet(user.token, "First", unit.id);
    const second = await createWorksheet(user.token, "Second", unit.id);
    const third = await createWorksheet(user.token, "Third", unit.id);
    const before = [
      await getWorksheet(user.token, first.id),
      await getWorksheet(user.token, second.id),
      await getWorksheet(user.token, third.id),
    ];

    const res = await moveRequest(user.token, first.id, { direction: "up" });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Worksheet is already at the top",
    });
    expect([
      await getWorksheet(user.token, first.id),
      await getWorksheet(user.token, second.id),
      await getWorksheet(user.token, third.id),
    ]).toEqual(before);
  });

  test("Rejects a downward move of the last worksheet and changes no row", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const first = await createWorksheet(user.token, "First", unit.id);
    const second = await createWorksheet(user.token, "Second", unit.id);
    const third = await createWorksheet(user.token, "Third", unit.id);
    const before = [
      await getWorksheet(user.token, first.id),
      await getWorksheet(user.token, second.id),
      await getWorksheet(user.token, third.id),
    ];

    const res = await moveRequest(user.token, third.id, {
      direction: "down",
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Worksheet is already at the bottom",
    });
    expect([
      await getWorksheet(user.token, first.id),
      await getWorksheet(user.token, second.id),
      await getWorksheet(user.token, third.id),
    ]).toEqual(before);
  });

  test("Rejects both directions for a unit with one worksheet", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const only = await createWorksheet(user.token, "Only", unit.id);
    const before = await getWorksheet(user.token, only.id);

    const up = await moveRequest(user.token, only.id, { direction: "up" });
    expect(up.status).toBe(400);
    expect(await up.json()).toEqual({
      error: "Worksheet is already at the top",
    });

    const down = await moveRequest(user.token, only.id, { direction: "down" });
    expect(down.status).toBe(400);
    expect(await down.json()).toEqual({
      error: "Worksheet is already at the bottom",
    });

    expect(await getWorksheet(user.token, only.id)).toEqual(before);
  });

  test("Rejects a move of a unitless worksheet with Worksheet has no unit", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "No unit");

    const res = await moveRequest(user.token, worksheet.id, {
      direction: "down",
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Worksheet has no unit" });
  });

  test("Moves a published worksheet", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const first = await createWorksheet(user.token, "First", unit.id);
    const second = await createWorksheet(user.token, "Second", unit.id);
    await setPublished(user.token, first.id);

    const res = await moveRequest(user.token, first.id, { direction: "down" });

    expect(res.status).toBe(200);
    const moved = await res.json<Worksheet>();
    expect(moved.id).toBe(first.id);
    expect(moved.isPublished).toBe(true);
    expect(moved.position).toBe(2);

    const list = await listOrderedByPosition(user.token, unit.id);
    expect(list.map((worksheet) => worksheet.id)).toEqual([
      second.id,
      first.id,
    ]);
    expect(list.map((worksheet) => worksheet.position)).toEqual([1, 2]);
  });

  test("Hides unknown, soft-deleted, and foreign worksheets from move with 404", async () => {
    const owner = await signUp();
    const other = await signUp();
    const unit = await createUnit(owner.token, "Owner unit");
    await createWorksheet(owner.token, "Active", unit.id);
    const removed = await createWorksheet(owner.token, "Removed", unit.id);
    await deleteWorksheet(owner.token, removed.id);
    const otherUnit = await createUnit(other.token, "Other unit");
    const foreign = await createWorksheet(other.token, "Foreign", otherUnit.id);

    const cases = [
      { label: "unknown", worksheetId: "no-such-worksheet" },
      { label: "soft-deleted", worksheetId: removed.id },
      { label: "foreign", worksheetId: foreign.id },
    ];

    for (const testCase of cases) {
      const res = await moveRequest(owner.token, testCase.worksheetId, {
        direction: "down",
      });
      expect(res.status, testCase.label).toBe(404);
      expect(res.headers.get("content-type") ?? "", testCase.label).toContain(
        "application/json",
      );
      expect(await res.json(), testCase.label).toEqual({
        error: "Worksheet not found",
      });
    }
  });

  test("Rejects a move without a session with 401", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const worksheet = await createWorksheet(user.token, "Sheet", unit.id);

    const control = await moveRequest(user.token, worksheet.id, {
      direction: "sideways",
    });
    expect(control.status).toBe(400);

    const res = await app.request(
      jsonRequest(movePath(worksheet.id), "PATCH", { direction: "down" }),
      undefined,
      env,
    );

    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  test("Rejects a move with a missing or invalid direction", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const first = await createWorksheet(user.token, "First", unit.id);
    const second = await createWorksheet(user.token, "Second", unit.id);
    const before = [
      await getWorksheet(user.token, first.id),
      await getWorksheet(user.token, second.id),
    ];

    const bodies = [
      {},
      { direction: "left" },
      { direction: "UP" },
      { direction: "" },
    ];
    for (const body of bodies) {
      const res = await moveRequest(user.token, first.id, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }

    expect([
      await getWorksheet(user.token, first.id),
      await getWorksheet(user.token, second.id),
    ]).toEqual(before);
  });

  test("Swaps exact positions across gaps and leaves other worksheets unchanged", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const first = await createWorksheet(user.token, "First", unit.id);
    const second = await createWorksheet(user.token, "Second", unit.id);
    const third = await createWorksheet(user.token, "Third", unit.id);
    await env.DB.prepare("UPDATE worksheet SET position = ? WHERE id = ?")
      .bind(5, second.id)
      .run();
    await env.DB.prepare("UPDATE worksheet SET position = ? WHERE id = ?")
      .bind(10, third.id)
      .run();
    const thirdBefore = await getWorksheet(user.token, third.id);

    const res = await moveRequest(user.token, first.id, { direction: "down" });

    expect(res.status).toBe(200);
    const moved = await res.json<Worksheet>();
    expect(moved.id).toBe(first.id);
    expect(moved.position).toBe(5);

    const list = await listOrderedByPosition(user.token, unit.id);
    expect(list.map((worksheet) => worksheet.id)).toEqual([
      second.id,
      first.id,
      third.id,
    ]);
    expect(list.map((worksheet) => worksheet.position)).toEqual([1, 5, 10]);
    expect(await getWorksheet(user.token, third.id)).toEqual(thirdBefore);
  });

  test("Skips soft-deleted worksheets when it finds the adjacent worksheet", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const first = await createWorksheet(user.token, "First", unit.id);
    const middle = await createWorksheet(user.token, "Middle", unit.id);
    const last = await createWorksheet(user.token, "Last", unit.id);
    await deleteWorksheet(user.token, middle.id);

    const res = await moveRequest(user.token, first.id, { direction: "down" });

    expect(res.status).toBe(200);
    const moved = await res.json<Worksheet>();
    expect(moved.id).toBe(first.id);
    expect(moved.position).toBe(3);

    const list = await listOrderedByPosition(user.token, unit.id);
    expect(list.map((worksheet) => worksheet.id)).toEqual([last.id, first.id]);
    expect(list.map((worksheet) => worksheet.position)).toEqual([1, 3]);

    const deletedRow = await env.DB.prepare(
      "SELECT position, deleted_at FROM worksheet WHERE id = ?",
    )
      .bind(middle.id)
      .first<{ position: number | null; deleted_at: number | null }>();
    expect(deletedRow?.position).toBe(2);
    expect(deletedRow?.deleted_at).not.toBeNull();
  });

  test("Leaves no active worksheet at the temporary position after a move", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    await createWorksheet(user.token, "First", unit.id);
    const second = await createWorksheet(user.token, "Second", unit.id);
    await createWorksheet(user.token, "Third", unit.id);

    const res = await moveRequest(user.token, second.id, { direction: "down" });
    expect(res.status).toBe(200);

    const positions = await activePositions(unit.id);
    expect(positions).toEqual([1, 2, 3]);
    expect(positions).not.toContain(4);
  });
});
