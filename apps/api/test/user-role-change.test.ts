import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

type Role = "user" | "teacher" | "admin";

type TestUser = {
  token: string;
  userId: string;
  name: string;
  email: string;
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

// Sign up a user with a chosen role and return the token and user data.
async function signUp(
  role: Role = "user",
  name = "Role Test User",
): Promise<TestUser> {
  const email = `user-role-${crypto.randomUUID()}@example.com`;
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
  await env.DB.prepare("UPDATE user SET role = ?, email_verified = 1 WHERE id = ?")
    .bind(role, body.user.id)
    .run();
  return { token: body.token, userId: body.user.id, name, email };
}

// Call the admin plugin set-role endpoint as one signed-in user.
function setRole(token: string, userId: unknown, role: unknown) {
  return app.request(
    authRequest("/api/auth/admin/set-role", "POST", token, { userId, role }),
    undefined,
    env,
  );
}

// Read the stored role of one user.
async function storedRole(userId: string) {
  const row = await env.DB.prepare("SELECT role FROM user WHERE id = ?")
    .bind(userId)
    .first<{ role: string }>();
  return row?.role;
}

describe("admin user role change", () => {
  test("changes a user from user to teacher", async () => {
    const admin = await signUp("admin", "Role Admin");
    const target = await signUp("user", "Role Target");

    const res = await setRole(admin.token, target.userId, "teacher");

    expect(res.status).toBe(200);
    const body = await res.json<{ user: { role: string } }>();
    expect(body.user.role).toBe("teacher");
    expect(await storedRole(target.userId)).toBe("teacher");

    const sessionRes = await app.request(
      authRequest("/api/auth/get-session", "GET", target.token),
      undefined,
      env,
    );
    expect(sessionRes.status).toBe(200);
    const session = await sessionRes.json<{ user: { role: string } }>();
    expect(session.user.role).toBe("teacher");
  });

  test("changes a user to admin and back to user", async () => {
    const admin = await signUp("admin", "Role Admin");
    const target = await signUp("user", "Role Target");

    const adminRes = await setRole(admin.token, target.userId, "admin");
    expect(adminRes.status).toBe(200);
    expect(await storedRole(target.userId)).toBe("admin");

    const userRes = await setRole(admin.token, target.userId, "user");
    expect(userRes.status).toBe(200);
    expect(await storedRole(target.userId)).toBe("user");
  });

  test("rejects a change to the signed-in admin's own role", async () => {
    const admin = await signUp("admin", "Role Admin");

    const res = await setRole(admin.token, admin.userId, "user");

    expect([400, 403]).toContain(res.status);
    expect(await storedRole(admin.userId)).toBe("admin");
  });

  test("rejects an array user id for the signed-in admin's own role", async () => {
    const admin = await signUp("admin", "Role Admin");

    const res = await setRole(admin.token, [admin.userId], "user");

    expect([400, 403]).toContain(res.status);
    expect(await storedRole(admin.userId)).toBe("admin");
  });

  // Guard: only an admin can call the set-role endpoint.
  test("forbids a non-admin caller from changing a role", async () => {
    const target = await signUp("user", "Role Target");
    const teacher = await signUp("teacher", "Role Teacher");
    const learner = await signUp("user", "Role Learner");

    for (const [role, caller] of [
      ["teacher", teacher],
      ["user", learner],
    ] as const) {
      const res = await setRole(caller.token, target.userId, "admin");
      expect(res.status, role).toBe(403);
      expect(await storedRole(target.userId)).toBe("user");
    }
  });

  // Guard: the endpoint accepts only the user, teacher, and admin roles.
  test("rejects an invalid role", async () => {
    const admin = await signUp("admin", "Role Admin");
    const target = await signUp("user", "Role Target");

    const res = await setRole(admin.token, target.userId, "superadmin");

    expect(res.status).toBe(400);
    expect(await storedRole(target.userId)).toBe("user");
  });
});
