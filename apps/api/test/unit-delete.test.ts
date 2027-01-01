import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

type Unit = {
  id: string;
  title: string;
};

type Worksheet = {
  id: string;
  title: string;
  unitId: string | null;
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

// Create one worksheet for the given user. Return the response body.
async function createWorksheet(
  token: string,
  title: string,
  unitId?: string,
) {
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

// Read one worksheet through the API for the given user.
async function getWorksheet(token: string, worksheetId: string) {
  const res = await app.request(
    authRequest(`/api/v1/worksheets/${worksheetId}`, "GET", token),
    undefined,
    env,
  );
  expect(res.status, "GET /api/v1/worksheets/:id must return the worksheet").toBe(
    200,
  );
  return res.json<Worksheet>();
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

describe("unit delete", () => {
  test("detaches every active linked worksheet when it deletes the unit", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "To delete");
    const first = await createWorksheet(user.token, "First", unit.id);
    const second = await createWorksheet(user.token, "Second", unit.id);

    const res = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "DELETE", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect(await getWorksheetUnitId(first.id)).toBeNull();
    expect(await getWorksheetUnitId(second.id)).toBeNull();
  });

  test("answers 204 on a delete when no worksheet links to the unit", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "No worksheets");

    const res = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "DELETE", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(204);
  });

  test("keeps the stored unit_id on soft-deleted linked worksheets", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "To delete");
    const worksheet = await createWorksheet(user.token, "Deleted", unit.id);
    const deleteWorksheetRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}`,
        "DELETE",
        user.token,
      ),
      undefined,
      env,
    );
    expect(deleteWorksheetRes.status).toBe(204);

    const res = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "DELETE", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(204);
    expect(await getWorksheetUnitId(worksheet.id)).toBe(unit.id);
  });

  test("keeps 404 on a delete of a unit owned by another user", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const unit = await createUnit(alice.token, "Alice unit");

    const res = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "DELETE", bob.token),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/json");
  });

  test("allows a PATCH of a former linked worksheet after the unit delete", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "To delete");
    const worksheet = await createWorksheet(user.token, "Linked", unit.id);

    const deleteRes = await app.request(
      authRequest(`/api/v1/units/${unit.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    // Load the worksheet after the delete. An edit form that loads
    // after the delete sends unitId: null.
    const stored = await getWorksheet(user.token, worksheet.id);
    const patchRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}`,
        "PATCH",
        user.token,
        { title: "Renamed", unitId: stored.unitId },
      ),
      undefined,
      env,
    );

    expect(patchRes.status).toBe(200);
    const patched = await patchRes.json<Worksheet>();
    expect(patched.title).toBe("Renamed");
    expect(patched.unitId).toBeNull();
  });

  test("documents the detach in the unit delete description", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);

    const spec = await res.json<{
      paths: Record<string, { delete?: { description?: string } }>;
    }>();
    const description = spec.paths["/api/v1/units/{id}"].delete?.description ?? "";
    expect(description).not.toMatch(/worksheets keep their unit_id link/i);
    expect(description).toMatch(/detach|null/i);
  });
});
