import { env } from "cloudflare:test";
import { afterEach, describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted web origins used by the tests.
const ORIGIN = "http://localhost:3000";
const XP_WEB_ORIGIN = "https://xp.icecreambat.com";
const ADMIN_ORIGIN = "https://admin.icecreambat.com";
// The mobile app declares the scheme "xp" in apps/xp/app.json.
const NATIVE_ORIGIN = "xp://";
// Base URLs declared in vitest.config.ts and wrangler.jsonc.
const BASE_URL = "http://localhost:8787";
const PRODUCTION_URL = "https://api.icecreambat.com";
const TURNSTILE_SECRET = "turnstile-test-secret";
const PASSWORD = "password123";

// The API reads the Turnstile secret from this binding.
const turnstileEnv = {
  ...env,
  TURNSTILE_SECRET_KEY: TURNSTILE_SECRET,
} as Cloudflare.Env;

// Mirrors the production values in wrangler.jsonc, including both web hosts.
const productionEnv = {
  ...env,
  ENVIRONMENT: "production",
  BETTER_AUTH_URL: PRODUCTION_URL,
  BETTER_AUTH_TRUSTED_ORIGINS:
    "https://admin.icecreambat.com,https://xp.icecreambat.com,xp://",
  TURNSTILE_SECRET_KEY: TURNSTILE_SECRET,
} as Cloudflare.Env;

const originalFetch = globalThis.fetch;

type TurnstileCall = {
  url: string;
  body: Record<string, unknown>;
};

type CapturedEmail = {
  from?: unknown;
  to?: unknown;
  subject?: unknown;
  html?: string;
  text?: string;
};

// Build a JSON request with an Origin header and optional extra headers.
function authRequest(
  path: string,
  method: string,
  origin: string,
  body?: unknown,
  options: { base?: string; headers?: Record<string, string> } = {},
) {
  return new Request(`${options.base ?? BASE_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      ...options.headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// Unique email per test. This keeps the tests independent of stored data.
function uniqueEmail(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}@example.com`;
}

// Read one stored user by email.
async function findUser(email: string) {
  return env.DB.prepare(
    "SELECT id, role, email_verified FROM user WHERE email = ?",
  )
    .bind(email)
    .first<{ id: string; role: string; email_verified: number }>();
}

// Read the email_verified flag of one stored user.
async function emailVerified(email: string) {
  const row = await findUser(email);
  return row?.email_verified;
}

// Fake email binding that records each send.
function installEmailCapture() {
  const sent: CapturedEmail[] = [];
  const send = async (message: CapturedEmail) => {
    sent.push(message);
    return { messageId: `fake-${sent.length}` };
  };
  const email = { send } as unknown as Cloudflare.Env["EMAIL"];
  return { sent, email };
}

// Request bindings with a fake email sender and the sender address.
function withEmail(email: Cloudflare.Env["EMAIL"]) {
  return {
    ...env,
    EMAIL: email,
    EMAIL_FROM: "noreply@test.example",
    BETTER_AUTH_URL: BASE_URL,
  } as Cloudflare.Env;
}

// Find the verification link in the text or HTML body of one email.
function verificationLink(message: CapturedEmail) {
  const body = `${message.html ?? ""}\n${message.text ?? ""}`;
  const match = body.match(/https?:\/\/[^\s"'<>]*\/verify-email[^\s"'<>]*/);
  if (!match) {
    return null;
  }
  return new URL(match[0].replace(/&amp;/g, "&"));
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

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("native auth path", () => {
  test("signs up on the native auth path without a Turnstile token", async () => {
    const calls = installTurnstileMock({
      success: true,
      hostname: "localhost",
    });
    const email = uniqueEmail("native");

    const res = await app.request(
      authRequest("/api/xp-auth/sign-up/email", "POST", NATIVE_ORIGIN, {
        name: "Native User",
        email,
        password: PASSWORD,
      }),
      undefined,
      turnstileEnv,
    );

    expect(res.status).toBe(200);
    const body = await res.json<{ user: { email: string; role?: string } }>();
    expect(body.user.email).toBe(email);
    expect(body.user.role).toBe("user");
    expect(calls).toHaveLength(0);
    expect(await findUser(email)).not.toBeNull();
  });

  test("rejects an untrusted origin on the native auth path", async () => {
    const email = uniqueEmail("native-evil");

    const res = await app.request(
      authRequest("/api/xp-auth/sign-up/email", "POST", "evil://", {
        name: "Native Evil",
        email,
        password: PASSWORD,
      }),
      undefined,
      turnstileEnv,
    );

    expect(res.status).toBe(403);
    expect(await findUser(email)).toBeNull();
  });

  test("verifies a sign-up email on the native auth path", async () => {
    const capture = installEmailCapture();
    const email = uniqueEmail("native-verify");
    const emailEnv = withEmail(capture.email);

    const signUpRes = await app.request(
      authRequest("/api/xp-auth/sign-up/email", "POST", NATIVE_ORIGIN, {
        name: "Native Verify",
        email,
        password: PASSWORD,
      }),
      undefined,
      emailEnv,
    );

    expect(signUpRes.status).toBe(200);
    expect(capture.sent).toHaveLength(1);
    const link = verificationLink(capture.sent[0]);
    expect(link).not.toBeNull();
    expect(link!.origin).toBe(BASE_URL);
    expect(link!.pathname).toBe("/api/xp-auth/verify-email");

    const verifyRes = await app.request(
      new Request(link!.href, { headers: { Origin: NATIVE_ORIGIN } }),
      undefined,
      emailEnv,
    );

    expect([302, 303]).toContain(verifyRes.status);
    expect(await emailVerified(email)).toBe(1);
  });

  test("blocks an unverified sign-in on the native auth path", async () => {
    const capture = installEmailCapture();
    const email = uniqueEmail("native-unverified");
    const emailEnv = withEmail(capture.email);

    const signUpRes = await app.request(
      authRequest("/api/xp-auth/sign-up/email", "POST", NATIVE_ORIGIN, {
        name: "Native Unverified",
        email,
        password: PASSWORD,
      }),
      undefined,
      emailEnv,
    );
    expect(signUpRes.status).toBe(200);
    await env.DB.prepare("UPDATE user SET role = ? WHERE email = ?")
      .bind("teacher", email)
      .run();

    const res = await app.request(
      authRequest("/api/xp-auth/sign-in/email", "POST", NATIVE_ORIGIN, {
        email,
        password: PASSWORD,
      }),
      undefined,
      emailEnv,
    );

    expect(res.status).toBe(403);
    const body = await res.json<{ message?: string }>();
    expect(body.message).toMatch(/not verified/i);
    expect(res.headers.getSetCookie()).toHaveLength(0);
    expect(await emailVerified(email)).toBe(0);
  });

  test("shares accounts, sessions, and roles between the auth paths", async () => {
    const capture = installEmailCapture();
    const email = uniqueEmail("shared");
    const emailEnv = withEmail(capture.email);

    const signUpRes = await app.request(
      authRequest("/api/xp-auth/sign-up/email", "POST", NATIVE_ORIGIN, {
        name: "Shared User",
        email,
        password: PASSWORD,
      }),
      undefined,
      emailEnv,
    );
    expect(signUpRes.status).toBe(200);
    await env.DB.prepare("UPDATE user SET email_verified = 1 WHERE email = ?")
      .bind(email)
      .run();

    const signInRes = await app.request(
      authRequest("/api/auth/sign-in/email", "POST", ORIGIN, {
        email,
        password: PASSWORD,
      }),
      undefined,
      emailEnv,
    );
    expect(signInRes.status).toBe(200);
    const signInBody = await signInRes.json<{
      user: { role?: string };
      token: string;
    }>();
    expect(signInBody.user.role).toBe("user");
    expect(signInBody.token).toBeTruthy();

    const sessionRes = await app.request(
      new Request(`${BASE_URL}/api/xp-auth/get-session`, {
        headers: {
          Authorization: `Bearer ${signInBody.token}`,
          Origin: NATIVE_ORIGIN,
        },
      }),
      undefined,
      emailEnv,
    );
    expect(sessionRes.status).toBe(200);
    const sessionBody = await sessionRes.json<{
      user: { email: string; role?: string };
    }>();
    expect(sessionBody.user.email).toBe(email);
    expect(sessionBody.user.role).toBe("user");
  });

  test("keeps the Google callback on the web auth path for native sign-in", async () => {
    const googleEnv = {
      ...env,
      GOOGLE_CLIENT_ID: "google-client-id",
      GOOGLE_CLIENT_SECRET: "google-client-secret",
    } as Cloudflare.Env;

    const res = await app.request(
      authRequest("/api/xp-auth/sign-in/social", "POST", NATIVE_ORIGIN, {
        provider: "google",
        callbackURL: "/",
      }),
      undefined,
      googleEnv,
    );

    expect(res.status).toBe(200);
    const body = await res.json<{ url: string }>();
    const redirectURI = new URL(body.url).searchParams.get("redirect_uri");
    expect(redirectURI).toBe(`${BASE_URL}/api/auth/callback/google`);
  });

  test("applies the sign-up rate limit on the native auth path", async () => {
    const capture = installEmailCapture();
    const emailEnv = withEmail(capture.email);
    const statuses: number[] = [];

    for (let attempt = 0; attempt < 10; attempt++) {
      const res = await app.request(
        authRequest(
          "/api/xp-auth/sign-up/email",
          "POST",
          NATIVE_ORIGIN,
          {
            name: "Rate User",
            email: uniqueEmail("rate"),
            password: PASSWORD,
          },
          { headers: { "x-forwarded-for": "10.0.20.1" } },
        ),
        undefined,
        emailEnv,
      );
      statuses.push(res.status);
      if (res.status === 429) {
        break;
      }
    }

    expect(statuses).toContain(200);
    expect(statuses).toContain(429);
  });
});

describe("Turnstile on the web auth path", () => {
  test("accepts an xp web sign-up with a valid Turnstile token", async () => {
    const calls = installTurnstileMock({
      success: true,
      hostname: "xp.icecreambat.com",
    });
    const email = uniqueEmail("xp-web");

    const res = await app.request(
      authRequest(
        "/api/auth/sign-up/email",
        "POST",
        XP_WEB_ORIGIN,
        { name: "XP Web", email, password: PASSWORD },
        {
          base: PRODUCTION_URL,
          headers: { "x-captcha-response": "valid-turnstile-token" },
        },
      ),
      undefined,
      productionEnv,
    );

    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toMatchObject({
      secret: TURNSTILE_SECRET,
      response: "valid-turnstile-token",
    });
    expect(await findUser(email)).not.toBeNull();
  });

  test("rejects an xp web sign-up without a Turnstile token", async () => {
    const calls = installTurnstileMock({
      success: true,
      hostname: "xp.icecreambat.com",
    });
    const email = uniqueEmail("xp-web-missing");

    const res = await app.request(
      authRequest(
        "/api/auth/sign-up/email",
        "POST",
        XP_WEB_ORIGIN,
        { name: "XP Web Missing", email, password: PASSWORD },
        { base: PRODUCTION_URL },
      ),
      undefined,
      productionEnv,
    );

    expect(res.status).toBe(400);
    expect(calls).toHaveLength(0);
    expect(await findUser(email)).toBeNull();
  });

  test("still requires a valid Turnstile token for admin sign-up", async () => {
    const calls = installTurnstileMock({
      success: true,
      hostname: "admin.icecreambat.com",
    });
    const missingEmail = uniqueEmail("admin-missing");

    const missingRes = await app.request(
      authRequest(
        "/api/auth/sign-up/email",
        "POST",
        ADMIN_ORIGIN,
        { name: "Admin Missing", email: missingEmail, password: PASSWORD },
        { base: PRODUCTION_URL },
      ),
      undefined,
      productionEnv,
    );

    expect(missingRes.status).toBe(400);
    expect(calls).toHaveLength(0);
    expect(await findUser(missingEmail)).toBeNull();

    const validEmail = uniqueEmail("admin-valid");
    const validRes = await app.request(
      authRequest(
        "/api/auth/sign-up/email",
        "POST",
        ADMIN_ORIGIN,
        { name: "Admin Valid", email: validEmail, password: PASSWORD },
        {
          base: PRODUCTION_URL,
          headers: { "x-captcha-response": "valid-turnstile-token" },
        },
      ),
      undefined,
      productionEnv,
    );

    expect(validRes.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(await findUser(validEmail)).not.toBeNull();
  });

  test("rejects an untrusted Turnstile hostname on the web auth path", async () => {
    const calls = installTurnstileMock({
      success: true,
      hostname: "evil.example",
    });
    const email = uniqueEmail("bad-host");

    const res = await app.request(
      authRequest(
        "/api/auth/sign-up/email",
        "POST",
        XP_WEB_ORIGIN,
        { name: "Bad Host", email, password: PASSWORD },
        {
          base: PRODUCTION_URL,
          headers: { "x-captcha-response": "valid-turnstile-token" },
        },
      ),
      undefined,
      productionEnv,
    );

    expect(res.status).toBe(403);
    expect(calls).toHaveLength(1);
    expect(await findUser(email)).toBeNull();
  });
});
