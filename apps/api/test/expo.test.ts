import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted web origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

// The mobile app declares the scheme "xp" in apps/xp/app.json.
const APP_ORIGIN = "xp://";
// In development, Expo serves the app from exp:// with a local IP.
const DEV_ORIGIN = "exp://192.168.1.4:8081";

// Mirrors the production values in wrangler.jsonc: the web origin
// plus the mobile app scheme. No exp:// wildcard in production.
const PRODUCTION_ENV = {
  ...env,
  ENVIRONMENT: "production",
  BETTER_AUTH_URL: "https://api.icecreambat.com",
  BETTER_AUTH_TRUSTED_ORIGINS: "https://admin.icecreambat.com,xp://",
};

// Build a JSON request with the given headers.
function jsonRequest(
  path: string,
  method: string,
  headers: Record<string, string>,
  body?: unknown,
) {
  return new Request(`${BASE_URL}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// Signs up with the given headers. Returns the response.
function signUp(headers: Record<string, string>, testEnv: Cloudflare.Env) {
  const email = `expo-${crypto.randomUUID()}@example.com`;
  return app.request(
    jsonRequest("/api/auth/sign-up/email", "POST", headers, {
      name: "Expo User",
      email,
      password: "password123",
    }),
    undefined,
    testEnv,
  );
}

describe("trusted mobile origins", () => {
  test("signs up with the xp:// scheme when the env trusts it", async () => {
    const res = await signUp({ Origin: APP_ORIGIN }, env);

    expect(res.status).toBe(200);
  });

  test("signs up with an exp:// dev origin when the env trusts the wildcard", async () => {
    // ENVIRONMENT is "test" in vitest.config.ts, not "production".
    const res = await signUp({ Origin: DEV_ORIGIN }, env);

    expect(res.status).toBe(200);
  });

  test("rejects sign-up from an untrusted scheme origin", async () => {
    const res = await signUp({ Origin: "evil://" }, env);

    expect(res.status).toBe(403);
  });

  test("rejects an exp:// origin in production", async () => {
    const res = await app.request(
      new Request("https://api.icecreambat.com/api/auth/sign-up/email", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: DEV_ORIGIN },
        body: JSON.stringify({
          name: "Expo User",
          email: `expo-${crypto.randomUUID()}@example.com`,
          password: "password123",
        }),
      }),
      undefined,
      PRODUCTION_ENV,
    );

    expect(res.status).toBe(403);
  });
});

describe("expo plugin", () => {
  // The Expo client sends the expo-origin header. React Native
  // requests carry no Origin header.
  test("rejects an expo-origin the env does not trust", async () => {
    const res = await signUp({ "expo-origin": "evil://" }, env);

    expect(res.status).toBe(403);
  });

  test("signs up through a trusted expo-origin without an Origin header", async () => {
    const res = await signUp({ "expo-origin": APP_ORIGIN }, env);

    expect(res.status).toBe(200);
  });
});

describe("bearer plugin", () => {
  test("still returns a bearer token on email sign-in", async () => {
    const email = `expo-${crypto.randomUUID()}@example.com`;
    const password = "password123";

    const signUpRes = await app.request(
      jsonRequest("/api/auth/sign-up/email", "POST", { Origin: ORIGIN }, {
        name: "Expo User",
        email,
        password,
      }),
      undefined,
      env,
    );
    const signUpBody = await signUpRes.json<{ user: { id: string } }>();
    await env.DB.prepare("UPDATE user SET email_verified = 1 WHERE id = ?")
      .bind(signUpBody.user.id)
      .run();

    const res = await app.request(
      jsonRequest("/api/auth/sign-in/email", "POST", { Origin: ORIGIN }, {
        email,
        password,
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(200);

    const body = await res.json<{ token: string }>();
    expect(body.token).toBeTruthy();
  });
});
