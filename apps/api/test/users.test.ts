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
  role: string;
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

// Sign up a new user with a chosen name and email. Return the token,
// id, name, and email.
async function signUp(name: string, email?: string) {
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
  await env.DB.prepare("UPDATE user SET role = ?, email_verified = 1 WHERE id = ?")
    .bind("admin", body.user.id)
    .run();
  return {
    token: body.token,
    userId: body.user.id,
    name,
    email: resolvedEmail,
  };
}

describe("users", () => {
  test("rejects unauthenticated GET /api/v1/users with 401", async () => {
    const res = await app.request(
      jsonRequest("/api/v1/users", "GET"),
      undefined,
      env,
    );

    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  test("lists users with id, name, email, and role", async () => {
    const token = `shape-${crypto.randomUUID()}`;
    const user = await signUp(
      `Picker ${token}`,
      `shape-${crypto.randomUUID()}@example.com`,
    );

    const res = await app.request(
      authRequest(
        `/api/v1/users?search=${encodeURIComponent(token)}`,
        "GET",
        user.token,
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<UserListResponse>();
    expect(body.page).toBe(1);
    expect(typeof body.limit).toBe("number");
    expect(body.total).toBe(1);
    expect(body.users).toHaveLength(1);
    expect(body.users[0]).toEqual({
      id: user.userId,
      name: user.name,
      email: user.email,
      role: "admin",
    });
    expect(Object.keys(body.users[0]).sort()).toEqual([
      "email",
      "id",
      "name",
      "role",
    ]);
  });

  test("filters users by name or email case-insensitively", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const nameToken = `Name${suffix}`;
    const emailToken = `email${suffix}`;
    const byName = await signUp(
      `Owner ${nameToken}`,
      `other-${crypto.randomUUID()}@example.com`,
    );
    const byEmail = await signUp(
      "Other User",
      `${emailToken}@example.com`,
    );

    const nameRes = await app.request(
      authRequest(
        `/api/v1/users?search=${encodeURIComponent(nameToken.toLowerCase())}&limit=100`,
        "GET",
        byName.token,
      ),
      undefined,
      env,
    );
    expect(nameRes.status).toBe(200);
    const nameBody = await nameRes.json<UserListResponse>();
    expect(nameBody.users.map((row) => row.id)).toContain(byName.userId);
    expect(nameBody.users.map((row) => row.id)).not.toContain(byEmail.userId);

    const emailRes = await app.request(
      authRequest(
        `/api/v1/users?search=${encodeURIComponent(emailToken.toUpperCase())}&limit=100`,
        "GET",
        byName.token,
      ),
      undefined,
      env,
    );
    expect(emailRes.status).toBe(200);
    const emailBody = await emailRes.json<UserListResponse>();
    expect(emailBody.users.map((row) => row.id)).toContain(byEmail.userId);
    expect(emailBody.users.map((row) => row.id)).not.toContain(byName.userId);
  });

  test("paginates and sorts users by name, then id", async () => {
    const prefix = `sort-${crypto.randomUUID().slice(0, 8)}`;
    const caller = await signUp(
      "Page Caller",
      `caller-${crypto.randomUUID()}@example.com`,
    );
    const created = [
      await signUp(`${prefix} Alpha`),
      await signUp(`${prefix} Bravo`),
      await signUp(`${prefix} Delta`),
      await signUp(`${prefix} Delta`),
    ];

    const expected = [...created].sort((left, right) => {
      if (left.name < right.name) return -1;
      if (left.name > right.name) return 1;
      if (left.userId < right.userId) return -1;
      if (left.userId > right.userId) return 1;
      return 0;
    });

    const firstRes = await app.request(
      authRequest(
        `/api/v1/users?search=${encodeURIComponent(prefix)}&page=1&limit=2`,
        "GET",
        caller.token,
      ),
      undefined,
      env,
    );
    expect(firstRes.status).toBe(200);
    const firstBody = await firstRes.json<UserListResponse>();
    expect(firstBody.page).toBe(1);
    expect(firstBody.limit).toBe(2);
    expect(firstBody.total).toBe(4);
    expect(firstBody.users.map((row) => row.id)).toEqual(
      expected.slice(0, 2).map((row) => row.userId),
    );

    const secondRes = await app.request(
      authRequest(
        `/api/v1/users?search=${encodeURIComponent(prefix)}&page=2&limit=2`,
        "GET",
        caller.token,
      ),
      undefined,
      env,
    );
    expect(secondRes.status).toBe(200);
    const secondBody = await secondRes.json<UserListResponse>();
    expect(secondBody.page).toBe(2);
    expect(secondBody.limit).toBe(2);
    expect(secondBody.total).toBe(4);
    expect(secondBody.users.map((row) => row.id)).toEqual(
      expected.slice(2, 4).map((row) => row.userId),
    );
  });

  test("treats LIKE wildcard characters as literal search text", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const caller = await signUp(
      "Wildcard Caller",
      `caller-${crypto.randomUUID()}@example.com`,
    );
    const percent = await signUp(`Percent%${suffix}`);
    const percentOther = await signUp(`PercentX${suffix}`);
    const underscore = await signUp(`Under_score-${suffix}`);
    const underscoreOther = await signUp(`UnderXscore-${suffix}`);

    const percentRes = await app.request(
      authRequest(
        `/api/v1/users?search=${encodeURIComponent(`%${suffix}`)}&limit=100`,
        "GET",
        caller.token,
      ),
      undefined,
      env,
    );
    expect(percentRes.status).toBe(200);
    const percentBody = await percentRes.json<UserListResponse>();
    expect(percentBody.users.map((row) => row.id)).toEqual([percent.userId]);
    expect(percentBody.users.map((row) => row.id)).not.toContain(
      percentOther.userId,
    );

    const underscoreRes = await app.request(
      authRequest(
        `/api/v1/users?search=${encodeURIComponent(`_score-${suffix}`)}&limit=100`,
        "GET",
        caller.token,
      ),
      undefined,
      env,
    );
    expect(underscoreRes.status).toBe(200);
    const underscoreBody = await underscoreRes.json<UserListResponse>();
    expect(underscoreBody.users.map((row) => row.id)).toEqual([
      underscore.userId,
    ]);
    expect(underscoreBody.users.map((row) => row.id)).not.toContain(
      underscoreOther.userId,
    );
  });

  test("filters non-ASCII names case-insensitively", async () => {
    const suffix = crypto.randomUUID().slice(0, 8);
    const unicode = await signUp(`ÉLODIE-${suffix}`);
    const other = await signUp(`Other-${suffix}`);

    const res = await app.request(
      authRequest(
        `/api/v1/users?search=${encodeURIComponent(`élodie-${suffix}`)}&limit=100`,
        "GET",
        unicode.token,
      ),
      undefined,
      env,
    );
    expect(res.status).toBe(200);
    const body = await res.json<UserListResponse>();
    expect(body.users.map((row) => row.id)).toEqual([unicode.userId]);
    expect(body.users.map((row) => row.id)).not.toContain(other.userId);
  });
});
