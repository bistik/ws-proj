import { env } from "cloudflare:test";
import { afterEach, describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";
const TURNSTILE_SECRET = "turnstile-test-secret";

// The API reads the Turnstile secret from this binding.
const testEnv = {
  ...env,
  TURNSTILE_SECRET_KEY: TURNSTILE_SECRET,
} as Cloudflare.Env;

const originalFetch = globalThis.fetch;

type TurnstileCall = {
  url: string;
  body: Record<string, unknown>;
};

// Build a sign-up request with an optional Turnstile token header.
function signUpRequest(email: string, token?: string) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Origin: ORIGIN,
  };
  if (token !== undefined) {
    headers["x-captcha-response"] = token;
  }
  return new Request(`${BASE_URL}/api/auth/sign-up/email`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: "Turnstile Test",
      email,
      password: "password123",
    }),
  });
}

async function readRawBody(input: RequestInfo | URL, init?: RequestInit) {
  if (typeof init?.body === "string") {
    return init.body;
  }
  if (input instanceof Request) {
    try {
      return await input.clone().text();
    } catch {
      return "";
    }
  }
  return "";
}

// Mock the Turnstile siteverify endpoint and record each call.
function installTurnstileMock(result: Record<string, unknown>) {
  const calls: TurnstileCall[] = [];
  globalThis.fetch = (async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const rawBody = await readRawBody(input, init);
    let body: Record<string, unknown> = {};
    try {
      body = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      body = {};
    }
    calls.push({ url, body });
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  return calls;
}

async function findUser(email: string) {
  return env.DB.prepare("SELECT id, role FROM user WHERE email = ?")
    .bind(email)
    .first<{ id: string; role: string }>();
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("Turnstile sign-up", () => {
  test("sign-up with a valid Turnstile token creates a user with role user", async () => {
    const calls = installTurnstileMock({
      success: true,
      hostname: "localhost",
    });
    const email = `turnstile-valid-${crypto.randomUUID()}@example.com`;

    const res = await app.request(
      signUpRequest(email, "valid-turnstile-token"),
      undefined,
      testEnv,
    );

    expect(res.status).toBe(200);
    const body = await res.json<{ user: { role?: string } }>();
    expect(body.user.role).toBe("user");
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toMatchObject({
      secret: TURNSTILE_SECRET,
      response: "valid-turnstile-token",
    });
  });

  test("sign-up without a Turnstile token is rejected and creates no user", async () => {
    const calls = installTurnstileMock({
      success: true,
      hostname: "localhost",
    });
    const email = `turnstile-missing-${crypto.randomUUID()}@example.com`;

    const res = await app.request(
      signUpRequest(email),
      undefined,
      testEnv,
    );

    expect(res.status).toBe(400);
    expect(await findUser(email)).toBeNull();
    expect(calls).toHaveLength(0);
  });

  test("sign-up with an invalid Turnstile token is rejected and creates no user", async () => {
    const calls = installTurnstileMock({
      success: false,
      "error-codes": ["invalid-input-response"],
    });
    const email = `turnstile-invalid-${crypto.randomUUID()}@example.com`;

    const res = await app.request(
      signUpRequest(email, "invalid-turnstile-token"),
      undefined,
      testEnv,
    );

    expect(res.status).toBe(403);
    expect(await findUser(email)).toBeNull();
    expect(calls).toHaveLength(1);
  });
});
