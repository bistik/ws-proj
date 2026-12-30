import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

/**
 * API tests. They follow the Hono testing guide:
 * https://hono.dev/docs/guides/testing
 *
 * Each request goes directly to the Hono app. The Cloudflare Vitest plugin
 * supplies the Workers bindings, including a simulated D1 database.
 */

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

describe("root", () => {
  test("GET / returns the hello world message", async () => {
    const res = await app.request(`${BASE_URL}/`, undefined, env);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ message: "Hello world" });
  });

  test("GET on an unknown route returns 404", async () => {
    const res = await app.request(`${BASE_URL}/no-such-route`, undefined, env);

    expect(res.status).toBe(404);
  });
});

describe("auth flow", () => {
  // Unique per run. This keeps the tests independent of stored data.
  const email = `test-${crypto.randomUUID()}@example.com`;
  const password = "password123";
  const name = "Test User";

  // Filled by the sign-up and sign-in tests.
  let sessionCookie = "";
  let bearerToken = "";

  test("GET /api/auth/ok reports a healthy database", async () => {
    const res = await app.request(
      jsonRequest("/api/auth/ok", "GET"),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  test("sign-up creates a user and sets a session cookie", async () => {
    const res = await app.request(
      jsonRequest("/api/auth/sign-up/email", "POST", { name, email, password }),
      undefined,
      env,
    );

    expect(res.status).toBe(200);

    const body = await res.json<{
      user: { id: string; email: string };
      token: string;
    }>();
    expect(body.user.id).toBeTruthy();
    expect(body.user.email).toBe(email);
    expect(body.token).toBeTruthy();

    sessionCookie = cookieHeader(res);
    expect(sessionCookie).toContain("better-auth.session_token");
  });

  test("sign-in rejects a wrong password", async () => {
    const res = await app.request(
      jsonRequest("/api/auth/sign-in/email", "POST", {
        email,
        password: "wrong-password",
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(401);
  });

  test("sign-in returns the user and a bearer token", async () => {
    const res = await app.request(
      jsonRequest("/api/auth/sign-in/email", "POST", { email, password }),
      undefined,
      env,
    );

    expect(res.status).toBe(200);

    const body = await res.json<{ user: { email: string }; token: string }>();
    expect(body.user.email).toBe(email);
    expect(body.token).toBeTruthy();

    bearerToken = body.token;
    sessionCookie = cookieHeader(res);
    expect(sessionCookie).toContain("better-auth.session_token");
  });

  test("get-session accepts the session cookie", async () => {
    const res = await app.request(
      new Request(`${BASE_URL}/api/auth/get-session`, {
        headers: { Cookie: sessionCookie, Origin: ORIGIN },
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(200);

    const body = await res.json<{
      session: { userId: string };
      user: { email: string };
    }>();
    expect(body.user.email).toBe(email);
    expect(body.session.userId).toBeTruthy();
  });

  test("get-session accepts the bearer token", async () => {
    const res = await app.request(
      new Request(`${BASE_URL}/api/auth/get-session`, {
        headers: { Authorization: `Bearer ${bearerToken}`, Origin: ORIGIN },
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(200);

    const body = await res.json<{ user: { email: string } }>();
    expect(body.user.email).toBe(email);
  });
});

describe("documentation", () => {
  test("OpenAPI docs are enabled outside production", async () => {
    // ENVIRONMENT is "test" in vitest.config.ts, not "production".
    const res = await app.request(
      jsonRequest("/api/auth/reference", "GET"),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
  });

  test("GET /api/openapi.json serves the full v1 API spec", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");

    const spec = await res.json<{
      openapi: string;
      paths: Record<string, unknown>;
      components: { securitySchemes: Record<string, unknown> };
    }>();
    expect(spec.openapi).toBe("3.1.0");
    expect(Object.keys(spec.paths).sort()).toEqual(
      [
        "/api/v1/worksheets",
        "/api/v1/worksheets/{id}",
        "/api/v1/worksheets/{id}/copy",
        "/api/v1/worksheets/{id}/move",
        "/api/v1/units",
        "/api/v1/units/{id}",
        "/api/v1/tracks/assignments",
        "/api/v1/tracks/assignments/latest",
        "/api/v1/tracks/assignments/{id}",
        "/api/v1/tracks",
        "/api/v1/tracks/{id}",
        "/api/v1/tracks/{id}/units",
        "/api/v1/tracks/{id}/units/{unitId}",
        "/api/v1/tracks/{id}/assignments",
        "/api/v1/tracks/{id}/assignments/{assignmentId}",
        "/api/v1/badges",
        "/api/v1/badges/{id}",
        "/api/v1/badge-settings",
        "/api/v1/worksheets/{worksheetId}/questions",
        "/api/v1/worksheets/{worksheetId}/questions/{id}",
        "/api/v1/worksheets/{worksheetId}/questions/{id}/move",
        "/api/v1/worksheets/{worksheetId}/questions/{id}/options",
        "/api/v1/worksheets/{worksheetId}/questions/{id}/options/{optionId}",
        "/api/v1/worksheets/{worksheetId}/questions/{id}/remix",
        "/api/v1/worksheets/{worksheetId}/progress",
        "/api/v1/worksheets/{worksheetId}/questions/{questionId}/answer",
        "/api/v1/worksheets/{worksheetId}/submissions",
        "/api/v1/worksheets/{worksheetId}/submissions/{id}",
        "/api/v1/badge-earnings",
        "/api/v1/badge-earnings/summary",
        "/api/v1/users",
        "/api/v1/llm-calls",
        "/api/v1/follows",
        "/api/v1/follows/followers",
        "/api/v1/follows/following",
        "/api/v1/follows/requests",
        "/api/v1/follows/requests/incoming",
        "/api/v1/follows/requests/outgoing",
        "/api/v1/follows/requests/{id}",
        "/api/v1/follows/requests/{id}/accept",
        "/api/v1/follows/requests/{id}/decline",
        "/api/v1/follows/{id}",
        "/api/v1/notifications",
        "/api/v1/notifications/{id}/read",
      ].sort(),
    );
    expect(Object.keys(spec.components.securitySchemes)).toEqual(
      expect.arrayContaining(["bearerAuth", "cookieAuth"]),
    );
  });

  test("the spec documents the question endpoint methods and views", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);

    const spec = await res.json<{
      paths: Record<
        string,
        Record<string, { tags?: string[]; description?: string }>
      >;
    }>();
    const collection = spec.paths["/api/v1/worksheets/{worksheetId}/questions"];
    expect(Object.keys(collection)).toEqual(["get", "post"]);
    expect(collection.get.tags).toEqual(["questions"]);
    expect(collection.get.description).toContain("owner view");
    expect(collection.post.description).toContain("owner view");

    const item = spec.paths["/api/v1/worksheets/{worksheetId}/questions/{id}"];
    expect(Object.keys(item)).toEqual(["get", "patch", "delete"]);
    expect(item.get.tags).toEqual(["questions"]);
    expect(item.get.description).toContain("student view");

    const options =
      spec.paths["/api/v1/worksheets/{worksheetId}/questions/{id}/options"];
    expect(Object.keys(options)).toEqual(["post"]);

    const option =
      spec.paths[
        "/api/v1/worksheets/{worksheetId}/questions/{id}/options/{optionId}"
      ];
    expect(Object.keys(option)).toEqual(["delete"]);
  });

  test("GET /api/docs serves the docs page outside production", async () => {
    const res = await app.request(jsonRequest("/api/docs", "GET"), undefined, env);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    const html = await res.text();
    expect(html).toContain("/api/openapi.json");
  });

  test("GET /api/openapi.json returns 404 in production", async () => {
    const productionEnv = { ...env, ENVIRONMENT: "production" };
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      productionEnv,
    );

    expect(res.status).toBe(404);
  });

  test("GET /api/docs returns 404 in production", async () => {
    const productionEnv = { ...env, ENVIRONMENT: "production" };
    const res = await app.request(
      jsonRequest("/api/docs", "GET"),
      undefined,
      productionEnv,
    );

    expect(res.status).toBe(404);
  });
});
