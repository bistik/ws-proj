import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import { buildAuth } from "../src/auth";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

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

// Extract the Set-Cookie headers as one Cookie header value.
function cookieHeader(res: Response) {
  return res.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

// Sign up a new user and return the response, body, and email.
async function signUp() {
  const email = `roles-${crypto.randomUUID()}@example.com`;
  const res = await app.request(
    jsonRequest("/api/auth/sign-up/email", "POST", {
      name: "Role Test User",
      email,
      password: "password123",
    }),
    undefined,
    env,
  );
  expect(res.status, "sign-up must create the user").toBe(200);
  const body = await res.json<{
    user: { id: string; role?: string };
    token: string;
  }>();
  return { res, body, email };
}

// Ask the auth instance if a role has the given permissions.
async function can(
  role: string,
  permissions: Record<string, string[]>,
): Promise<boolean> {
  const auth = buildAuth(env, BASE_URL);
  const api = auth.api as unknown as {
    userHasPermission(input: {
      body: { role: string; permissions: Record<string, string[]> };
    }): Promise<{ success: boolean }>;
  };
  const result = await api.userHasPermission({
    body: { role, permissions },
  });
  return result.success;
}

// Read the column names of one SQLite table.
async function columns(table: string) {
  const { results } = await env.DB.prepare(`PRAGMA table_info(${table})`).all<{
    name: string;
  }>();
  return results.map((row) => row.name);
}

describe("auth roles", () => {
  test("sign-up assigns the default role user", async () => {
    const { body } = await signUp();

    expect(body.user.role).toBe("user");

    const row = await env.DB.prepare("SELECT role FROM user WHERE id = ?")
      .bind(body.user.id)
      .first<{ role: string }>();
    expect(row?.role).toBe("user");
  });

  test("get-session includes the user role", async () => {
    const { res } = await signUp();

    const sessionRes = await app.request(
      new Request(`${BASE_URL}/api/auth/get-session`, {
        headers: { Cookie: cookieHeader(res), Origin: ORIGIN },
      }),
      undefined,
      env,
    );

    expect(sessionRes.status).toBe(200);
    const body = await sessionRes.json<{ user: { role?: string } }>();
    expect(body.user.role).toBe("user");
  });

  test("adds the admin plugin columns to user and session", async () => {
    expect(await columns("user")).toEqual(
      expect.arrayContaining([
        "role",
        "banned",
        "ban_reason",
        "ban_expires",
      ]),
    );
    expect(await columns("session")).toContain("impersonated_by");
  });

  test("allows admin permissions for admin and custom actions", async () => {
    expect(await can("admin", { user: ["list"], session: ["revoke"] })).toBe(
      true,
    );
    expect(
      await can("admin", {
        worksheet: ["create"],
        question: ["create"],
        unit: ["create"],
        track: ["create"],
        submission: ["read"],
        badge: ["create"],
        badgeSetting: ["update"],
        teacherStudent: ["request"],
      }),
    ).toBe(true);
  });

  test("allows teacher authoring, submission read, and teacher-student actions", async () => {
    expect(
      await can("teacher", {
        worksheet: ["create"],
        question: ["create"],
        unit: ["create"],
        track: ["create"],
        submission: ["read"],
        teacherStudent: ["request"],
      }),
    ).toBe(true);
  });

  test("denies teacher badge, badge-setting, and user management actions", async () => {
    expect(await can("teacher", { badge: ["create"] })).toBe(false);
    expect(await can("teacher", { badgeSetting: ["update"] })).toBe(false);
    expect(await can("teacher", { user: ["list"] })).toBe(false);
  });

  test("denies user admin and authoring actions", async () => {
    expect(await can("user", { user: ["list"] })).toBe(false);
    expect(await can("user", { worksheet: ["create"] })).toBe(false);
  });
});
