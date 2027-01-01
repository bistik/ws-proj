import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

type Role = "user" | "teacher" | "admin";

type UserSummary = {
  id: string;
  name: string;
  email: string;
  role: string;
};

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

// Sign up a user with a chosen role, name, and email. Return token and row.
async function signUp(
  role: Role,
  name: string,
  email = `test-${crypto.randomUUID()}@example.com`,
) {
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
  return {
    token: body.token,
    userId: body.user.id,
    name,
    email,
    role,
  };
}

describe("users roles", () => {
  test("returns the role of each user in the list", async () => {
    const admin = await signUp("admin", "Role List Admin");
    const token = `role-${crypto.randomUUID().slice(0, 8)}`;
    const teacher = await signUp(
      "teacher",
      `Role ${token} Teacher`,
      `teacher-${token}@example.com`,
    );
    const learner = await signUp(
      "user",
      `Role ${token} Learner`,
      `learner-${token}@example.com`,
    );

    const res = await app.request(
      authRequest(
        `/api/v1/users?search=${encodeURIComponent(token)}&limit=100`,
        "GET",
        admin.token,
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<UserListResponse>();
    expect(body.total).toBe(2);
    expect(body.users).toHaveLength(2);

    const byId = new Map(body.users.map((row) => [row.id, row]));
    expect(byId.get(teacher.userId)).toEqual({
      id: teacher.userId,
      name: teacher.name,
      email: teacher.email,
      role: "teacher",
    });
    expect(byId.get(learner.userId)).toEqual({
      id: learner.userId,
      name: learner.name,
      email: learner.email,
      role: "user",
    });
    expect(Object.keys(byId.get(teacher.userId) ?? {}).sort()).toEqual([
      "email",
      "id",
      "name",
      "role",
    ]);
  });

  // Guard: GET /api/v1/users stays admin only.
  test("forbids a non-admin caller from listing users", async () => {
    const teacher = await signUp("teacher", "Forbidden Teacher");
    const learner = await signUp("user", "Forbidden Learner");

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
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(await res.json()).toEqual({ error: "Forbidden" });
    }
  });

  test("documents the role in the OpenAPI user list response", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);

    type Operation = {
      summary?: string;
      description?: string;
      responses?: Record<string, { description?: string }>;
    };
    const spec = await res.json<{
      paths: Record<string, Record<string, Operation | undefined>>;
      components: {
        schemas: Record<string, { properties?: Record<string, unknown> }>;
      };
    }>();
    const operation = spec.paths["/api/v1/users"]?.get;
    expect(operation, "GET /api/v1/users must be documented").toBeDefined();

    const text = [
      operation?.summary ?? "",
      operation?.description ?? "",
      operation?.responses?.["200"]?.description ?? "",
    ]
      .join(" ")
      .toLowerCase();
    expect(text).toContain("role");
    expect(spec.components.schemas.User?.properties).toHaveProperty("role");
  });
});
