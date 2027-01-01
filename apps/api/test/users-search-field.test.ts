import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

// Shape of one user in the picker list response.
type UserSummary = {
  id: string;
  name: string;
  email: string;
};

// Shape of the user list response.
type UserListResponse = {
  users: UserSummary[];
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

// Sign up a new user with a role and a unique or chosen email.
async function signUp(
  name: string,
  email?: string,
  role: "admin" | "teacher" | "user" = "admin",
) {
  const resolvedEmail = email ?? `test-${crypto.randomUUID()}@example.com`;
  const res = await app.request(
    jsonRequest("/api/auth/sign-up/email", "POST", {
      name,
      email: resolvedEmail,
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
  return {
    token: body.token,
    userId: body.user.id,
    name,
    email: resolvedEmail,
  };
}

// Lists users with a raw query string.
async function listUsers(token: string, query: string) {
  return app.request(
    authRequest(`/api/v1/users?${query}`, "GET", token),
    undefined,
    env,
  );
}

describe("users searchField", () => {
  // Guard: GET /api/v1/users stays admin only.
  test("forbids a teacher and a learner from listing users", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const teacher = await signUp(
      "Teacher Caller",
      `teacher-${suffix}@example.com`,
      "teacher",
    );
    const learner = await signUp(
      "Learner Caller",
      `learner-${suffix}@example.com`,
      "user",
    );

    for (const [role, token] of [
      ["teacher", teacher.token],
      ["learner", learner.token],
    ] as const) {
      const res = await app.request(
        authRequest("/api/v1/users", "GET", token),
        undefined,
        env,
      );
      expect(res.status, role).toBe(403);
      expect(await res.json()).toEqual({ error: "Forbidden" });
    }
  });

  test("matches only the name when searchField is name", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const token = `name${suffix}`;
    const caller = await signUp(
      "Field Caller",
      `caller-${suffix}@example.com`,
    );
    const byName = await signUp(
      `Owner ${token}`,
      `name-${suffix}@example.com`,
    );
    const byEmail = await signUp(
      "Other Person",
      `${token}@example.com`,
    );

    const res = await listUsers(
      caller.token,
      `search=${encodeURIComponent(token.toUpperCase())}&searchField=name&limit=100`,
    );

    expect(res.status).toBe(200);
    const body = await res.json<UserListResponse>();
    expect(body.users.map((row) => row.id)).toEqual([byName.userId]);
    expect(body.users.map((row) => row.id)).not.toContain(byEmail.userId);
  });

  test("matches only the email when searchField is email", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const token = `mail${suffix}`;
    const caller = await signUp(
      "Field Caller",
      `caller-${suffix}@example.com`,
    );
    const byName = await signUp(
      `Owner ${token}`,
      `name-${suffix}@example.com`,
    );
    const byEmail = await signUp(
      "Other Person",
      `${token}@example.com`,
    );

    const res = await listUsers(
      caller.token,
      `search=${encodeURIComponent(token.toUpperCase())}&searchField=email&limit=100`,
    );

    expect(res.status).toBe(200);
    const body = await res.json<UserListResponse>();
    expect(body.users.map((row) => row.id)).toEqual([byEmail.userId]);
    expect(body.users.map((row) => row.id)).not.toContain(byName.userId);
  });

  // Guard: a missing searchField keeps matching the name or the email.
  test("matches the name or the email when searchField is missing", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const token = `both${suffix}`;
    const caller = await signUp(
      "Field Caller",
      `caller-${suffix}@example.com`,
    );
    const byName = await signUp(
      `Owner ${token}`,
      `name-${suffix}@example.com`,
    );
    const byEmail = await signUp(
      "Other Person",
      `${token}@example.com`,
    );

    const res = await listUsers(
      caller.token,
      `search=${encodeURIComponent(token.toUpperCase())}&limit=100`,
    );

    expect(res.status).toBe(200);
    const body = await res.json<UserListResponse>();
    const ids = body.users.map((row) => row.id);
    expect(ids).toHaveLength(2);
    expect(ids).toEqual(
      expect.arrayContaining([byName.userId, byEmail.userId]),
    );
  });

  test("rejects an invalid searchField with 400", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const caller = await signUp(
      "Field Caller",
      `caller-${suffix}@example.com`,
    );

    const res = await listUsers(
      caller.token,
      "search=abc&searchField=phone",
    );

    expect(res.status).toBe(400);
  });

  test("documents the searchField query parameter in the OpenAPI spec", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);

    type Parameter = {
      name?: string;
      in?: string;
      description?: string;
      schema?: { enum?: string[] };
    };
    type Operation = {
      description?: string;
      parameters?: Parameter[];
    };
    const spec = await res.json<{
      paths: Record<string, Record<string, Operation | undefined>>;
    }>();
    const operation = spec.paths["/api/v1/users"]?.get;
    expect(operation, "GET /api/v1/users must be documented").toBeDefined();
    const param = operation?.parameters?.find(
      (row) => row.name === "searchField" && row.in === "query",
    );
    expect(param, "searchField must be a query parameter").toBeDefined();
    expect(param?.schema?.enum).toEqual(["name", "email"]);

    const description = `${operation?.description ?? ""} ${param?.description ?? ""}`.toLowerCase();
    expect(description).toContain("name");
    expect(description).toContain("email");
  });
});
