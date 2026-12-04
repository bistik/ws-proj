import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

// Mirrors the production values in wrangler.jsonc.
const PRODUCTION_ENV = {
  ...env,
  ENVIRONMENT: "production",
  BETTER_AUTH_URL: "https://api.icecreambat.com",
  BETTER_AUTH_TRUSTED_ORIGINS: "https://admin.icecreambat.com",
};

// Signs up through the API. Returns the Set-Cookie headers.
async function signUpSetCookies(
  url: string,
  origin: string,
  testEnv: Cloudflare.Env,
) {
  // Unique per run. Keeps the tests independent of stored users.
  const email = `cors-${crypto.randomUUID()}@example.com`;
  const res = await app.request(
    new Request(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
      },
      body: JSON.stringify({
        name: "CORS User",
        email,
        password: "password123",
      }),
    }),
    undefined,
    testEnv,
  );

  expect(res.status).toBe(200);
  return res.headers.getSetCookie();
}

// The session cookie, without its attributes.
function sessionCookie(setCookies: string[]) {
  const cookie = setCookies.find((value) => value.includes("session_token"));
  expect(cookie).toBeTruthy();
  return cookie as string;
}

describe("cross-origin requests", () => {
  test("a preflight from a trusted origin gets CORS headers", async () => {
    const res = await app.request(
      new Request(`${BASE_URL}/api/auth/get-session`, {
        method: "OPTIONS",
        headers: {
          Origin: ORIGIN,
          "Access-Control-Request-Method": "GET",
        },
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    expect(res.headers.get("Access-Control-Allow-Credentials")).toBe("true");
    expect(res.headers.get("Access-Control-Allow-Methods")).toContain("GET");
  });

  test("a preflight from an untrusted origin gets no CORS headers", async () => {
    const res = await app.request(
      new Request(`${BASE_URL}/api/auth/get-session`, {
        method: "OPTIONS",
        headers: {
          Origin: "https://evil.example",
          "Access-Control-Request-Method": "GET",
        },
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  test("a trusted origin may read a response with credentials", async () => {
    const res = await app.request(
      new Request(`${BASE_URL}/api/auth/ok`, {
        headers: { Origin: ORIGIN },
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    expect(res.headers.get("Access-Control-Allow-Credentials")).toBe("true");
  });

  test("an untrusted origin gets no Access-Control-Allow-Origin header", async () => {
    const res = await app.request(
      new Request(`${BASE_URL}/api/auth/ok`, {
        headers: { Origin: "https://evil.example" },
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});

describe("session cookie domain", () => {
  test("sign-up shares the session cookie across subdomains in production", async () => {
    const setCookies = await signUpSetCookies(
      "https://api.icecreambat.com/api/auth/sign-up/email",
      "https://admin.icecreambat.com",
      PRODUCTION_ENV,
    );

    expect(sessionCookie(setCookies)).toContain("Domain=.icecreambat.com");
  });

  test("sign-up keeps a host-only cookie outside production", async () => {
    const setCookies = await signUpSetCookies(
      `${BASE_URL}/api/auth/sign-up/email`,
      ORIGIN,
      env,
    );

    expect(sessionCookie(setCookies)).not.toContain("Domain=");
  });
});
