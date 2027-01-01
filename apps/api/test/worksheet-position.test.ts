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

// Copy one worksheet. Return the new worksheet from the 201 response.
async function copyWorksheet(token: string, worksheetId: string) {
  const res = await app.request(
    authRequest(`/api/v1/worksheets/${worksheetId}/copy`, "POST", token),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/worksheets/{id}/copy must copy").toBe(201);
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

// Soft delete one unit of the given user.
async function deleteUnit(token: string, unitId: string) {
  const res = await app.request(
    authRequest(`/api/v1/units/${unitId}`, "DELETE", token),
    undefined,
    env,
  );
  expect(res.status, "DELETE /api/v1/units/{id} must delete the unit").toBe(204);
}

// Patch one worksheet with the given body.
async function patchWorksheet(
  token: string,
  worksheetId: string,
  body: unknown,
) {
  const res = await app.request(
    authRequest(`/api/v1/worksheets/${worksheetId}`, "PATCH", token, body),
    undefined,
    env,
  );
  expect(res.status, "PATCH /api/v1/worksheets/{id} must update").toBe(200);
  return res.json<Worksheet>();
}

// Set the created_at value of one worksheet row, in Unix seconds.
async function setWorksheetCreatedAt(id: string, seconds: number) {
  await env.DB.prepare("UPDATE worksheet SET created_at = ? WHERE id = ?")
    .bind(seconds, id)
    .run();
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

describe("worksheet position", () => {
  test("Assigns the next position inside a unit and null without a unit", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");

    const free = await createWorksheet(user.token, "Free worksheet");
    const first = await createWorksheet(user.token, "First", unit.id);
    const second = await createWorksheet(user.token, "Second", unit.id);

    expect(free.unitId).toBeNull();
    expect(free.position).toBeNull();
    expect(first.position).toBe(1);
    expect(second.position).toBe(2);
  });

  test("Allows two units to reuse the same positions", async () => {
    const user = await signUp();
    const unitA = await createUnit(user.token, "Unit A");
    const unitB = await createUnit(user.token, "Unit B");

    const a1 = await createWorksheet(user.token, "A 1", unitA.id);
    const a2 = await createWorksheet(user.token, "A 2", unitA.id);
    const b1 = await createWorksheet(user.token, "B 1", unitB.id);
    const b2 = await createWorksheet(user.token, "B 2", unitB.id);

    expect([a1.position, a2.position]).toEqual([1, 2]);
    expect([b1.position, b2.position]).toEqual([1, 2]);
  });

  test("Copies the unit and appends the copy with the next position", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    await createWorksheet(user.token, "First", unit.id);
    const source = await createWorksheet(user.token, "Source", unit.id);
    const free = await createWorksheet(user.token, "Free");

    const copy = await copyWorksheet(user.token, source.id);
    const freeCopy = await copyWorksheet(user.token, free.id);

    expect(source.position).toBe(2);
    expect(copy.unitId).toBe(unit.id);
    expect(copy.position).toBe(3);
    expect(freeCopy.unitId).toBeNull();
    expect(freeCopy.position).toBeNull();
  });

  test("Assigns the next position when PATCH changes the unit", async () => {
    const user = await signUp();
    const unitA = await createUnit(user.token, "Unit A");
    const unitB = await createUnit(user.token, "Unit B");
    const existing = await createWorksheet(user.token, "Existing", unitB.id);
    const moved = await createWorksheet(user.token, "Moved", unitA.id);

    const body = await patchWorksheet(user.token, moved.id, {
      unitId: unitB.id,
    });

    expect(existing.position).toBe(1);
    expect(body.unitId).toBe(unitB.id);
    expect(body.position).toBe(2);
  });

  test("Keeps the position when PATCH omits or repeats the unit", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const first = await createWorksheet(user.token, "First", unit.id);
    await createWorksheet(user.token, "Second", unit.id);

    const renamed = await patchWorksheet(user.token, first.id, {
      title: "Renamed",
    });
    expect(renamed.position).toBe(1);

    const sameUnit = await patchWorksheet(user.token, first.id, {
      unitId: unit.id,
    });
    expect(sameUnit.position).toBe(1);
  });

  test("Clears the position when PATCH detaches the unit", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const worksheet = await createWorksheet(user.token, "Linked", unit.id);

    const body = await patchWorksheet(user.token, worksheet.id, {
      unitId: null,
    });

    expect(body.unitId).toBeNull();
    expect(body.position).toBeNull();
  });

  test("Clears unitId and position when the unit is soft-deleted", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const first = await createWorksheet(user.token, "First", unit.id);
    const second = await createWorksheet(user.token, "Second", unit.id);

    await deleteUnit(user.token, unit.id);

    const firstAfter = await getWorksheet(user.token, first.id);
    const secondAfter = await getWorksheet(user.token, second.id);
    expect(firstAfter.unitId).toBeNull();
    expect(firstAfter.position).toBeNull();
    expect(secondAfter.unitId).toBeNull();
    expect(secondAfter.position).toBeNull();
  });

  test("Reuses the position of a soft-deleted worksheet", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const removed = await createWorksheet(user.token, "Removed", unit.id);
    expect(removed.position).toBe(1);
    await deleteWorksheet(user.token, removed.id);

    const replacement = await createWorksheet(user.token, "Replacement", unit.id);

    expect(replacement.position).toBe(1);
  });

  test("Orders the unit list by position with order=position", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const first = await createWorksheet(user.token, "First", unit.id);
    const second = await createWorksheet(user.token, "Second", unit.id);
    const third = await createWorksheet(user.token, "Third", unit.id);
    await setWorksheetCreatedAt(first.id, 100);
    await setWorksheetCreatedAt(second.id, 300);
    await setWorksheetCreatedAt(third.id, 200);

    const list = await listOrderedByPosition(user.token, unit.id);

    expect(list.map((worksheet) => worksheet.title)).toEqual([
      "First",
      "Second",
      "Third",
    ]);
    expect(list.map((worksheet) => worksheet.position)).toEqual([1, 2, 3]);
  });

  test("Rejects order=position without unitId", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    await createWorksheet(user.token, "Linked", unit.id);

    const withoutUnit = await app.request(
      authRequest("/api/v1/worksheets?order=position", "GET", user.token),
      undefined,
      env,
    );
    expect(withoutUnit.status).toBe(400);

    const withUnit = await app.request(
      authRequest(
        `/api/v1/worksheets?unitId=${unit.id}&order=position`,
        "GET",
        user.token,
      ),
      undefined,
      env,
    );
    expect(withUnit.status).toBe(200);
  });

  test("Keeps created_at as the default list order", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const first = await createWorksheet(user.token, "First", unit.id);
    const second = await createWorksheet(user.token, "Second", unit.id);
    const third = await createWorksheet(user.token, "Third", unit.id);
    await setWorksheetCreatedAt(first.id, 100);
    await setWorksheetCreatedAt(second.id, 300);
    await setWorksheetCreatedAt(third.id, 200);

    const res = await app.request(
      authRequest("/api/v1/worksheets", "GET", user.token),
      undefined,
      env,
    );
    expect(res.status).toBe(200);
    const body = await res.json<ListResponse>();

    expect(body.worksheets.map((worksheet) => worksheet.title)).toEqual([
      "Second",
      "Third",
      "First",
    ]);
    expect(body.worksheets.map((worksheet) => worksheet.position)).toEqual([
      2, 3, 1,
    ]);
  });

  test("Documents the worksheet position field and move path in OpenAPI", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);
    const spec = await res.json<{
      paths: Record<string, Record<string, unknown>>;
      components: {
        schemas: {
          Worksheet?: {
            properties?: Record<string, { description?: string }>;
          };
        };
      };
    }>();

    const movePath = spec.paths["/api/v1/worksheets/{id}/move"];
    expect(movePath).toBeDefined();
    expect(Object.keys(movePath ?? {})).toEqual(["patch"]);

    const position = spec.components.schemas.Worksheet?.properties?.position;
    expect(position).toBeDefined();
    const positionJson = JSON.stringify(position ?? {});
    expect(positionJson).toContain('"minimum":1');
    expect(positionJson).toMatch(/integer/);
    expect(positionJson).toMatch(/null/);
    expect(position?.description ?? "").toMatch(/rank inside the parent unit/i);
  });
});
