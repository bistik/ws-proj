import { env } from "cloudflare:test";
import { afterEach, describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Mobile app scheme declared in the test trusted origins.
const NATIVE_ORIGIN = "xp://";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";
// Admin page that receives the user from the reset link.
const RESET_PAGE = `${ORIGIN}/reset-password`;
// Sender address for the fake email binding.
const EMAIL_FROM = "noreply@test.example";
const PASSWORD = "password123";
const NEW_PASSWORD = "new-password456";
const TURNSTILE_SECRET = "turnstile-test-secret";
const originalFetch = globalThis.fetch;

// One message that the fake email binding captures.
type CapturedEmail = {
  from?: unknown;
  to?: unknown;
  subject?: unknown;
  html?: string;
  text?: string;
};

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
    EMAIL_FROM,
    BETTER_AUTH_URL: BASE_URL,
  } as Cloudflare.Env;
}

// Add the Turnstile secret so the web auth path enforces captcha.
function withCaptcha(email: Cloudflare.Env["EMAIL"]) {
  return {
    ...withEmail(email),
    TURNSTILE_SECRET_KEY: TURNSTILE_SECRET,
  } as Cloudflare.Env;
}

// Read the recipients of one captured email as a list of addresses.
function recipients(message: CapturedEmail) {
  const to = message.to;
  if (Array.isArray(to)) {
    return to.map((value) => String(value));
  }
  return to ? [String(to)] : [];
}

// Find the reset link in the text or HTML body of one email.
function resetLink(message: CapturedEmail) {
  const body = `${message.html ?? ""}\n${message.text ?? ""}`;
  const urls = body.match(/https?:\/\/[^\s"'<>]+/g) ?? [];
  const raw = urls.find((value) => value.includes("/reset-password"));
  if (!raw) {
    return null;
  }
  return new URL(raw.replace(/&amp;/g, "&"));
}

// Unique email per test. This keeps the tests independent of stored data.
function uniqueEmail() {
  return `reset-${crypto.randomUUID()}@example.com`;
}

// Request counter for separate rate limit buckets per request.
let requestCounter = 0;

// Give each auth request its own client IP.
function nextClientIp() {
  requestCounter += 1;
  return `10.50.${Math.floor(requestCounter / 250)}.${(requestCounter % 250) + 1}`;
}

// Build a JSON request with a trusted Origin header and a client IP.
function jsonRequest(path: string, body: unknown, ip = nextClientIp()) {
  return new Request(`${BASE_URL}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: ORIGIN,
      "x-forwarded-for": ip,
    },
    body: JSON.stringify(body),
  });
}

// Build a JSON request with an optional Turnstile token header.
function captchaRequest(
  path: string,
  body: unknown,
  token?: string,
  origin = ORIGIN,
) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Origin: origin,
    "x-forwarded-for": nextClientIp(),
  };
  if (token !== undefined) {
    headers["x-captcha-response"] = token;
  }
  return new Request(`${BASE_URL}${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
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
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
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

// Create one verified account through sign-up and mark it verified.
async function createVerifiedUser(
  email: string,
  emailEnv: Cloudflare.Env,
) {
  const signUpRes = await app.request(
    jsonRequest("/api/auth/sign-up/email", {
      name: "Reset Test",
      email,
      password: PASSWORD,
    }),
    undefined,
    emailEnv,
  );
  expect(signUpRes.status).toBe(200);
  const body = await signUpRes.json<{ user: { id: string } }>();
  await env.DB.prepare("UPDATE user SET email_verified = 1 WHERE id = ?")
    .bind(body.user.id)
    .run();
}

describe("password reset", () => {
  test("the reset email callback builds a link to the admin reset page", async () => {
    const capture = installEmailCapture();
    const emailEnv = withEmail(capture.email);
    const email = uniqueEmail();
    await createVerifiedUser(email, emailEnv);
    capture.sent.length = 0;

    const res = await app.request(
      jsonRequest("/api/auth/request-password-reset", {
        email,
        redirectTo: RESET_PAGE,
      }),
      undefined,
      emailEnv,
    );

    expect(res.status).toBe(200);
    expect(capture.sent).toHaveLength(1);
    const message = capture.sent[0];
    expect(message.from).toBe(EMAIL_FROM);
    expect(recipients(message)).toContain(email);
    expect(String(message.subject)).toMatch(/reset|password/i);

    const link = resetLink(message);
    expect(link).not.toBeNull();
    expect(link!.origin).toBe(BASE_URL);
    expect(link!.pathname).toMatch(/^\/api\/auth\/reset-password\/[^/]+$/);
    expect(link!.searchParams.get("callbackURL")).toBe(RESET_PAGE);

    const token = decodeURIComponent(link!.pathname.split("/").pop() ?? "");
    expect(token).toBeTruthy();

    const redirectRes = await app.request(
      new Request(link!.href, { headers: { Origin: ORIGIN } }),
      undefined,
      emailEnv,
    );

    expect([302, 303]).toContain(redirectRes.status);
    const location = new URL(redirectRes.headers.get("location") ?? "");
    expect(location.origin + location.pathname).toBe(RESET_PAGE);
    expect(location.searchParams.get("token")).toBe(token);
  });

  test("a valid token sets a new password and sign-in works with it", async () => {
    const capture = installEmailCapture();
    const emailEnv = withEmail(capture.email);
    const email = uniqueEmail();
    await createVerifiedUser(email, emailEnv);
    capture.sent.length = 0;

    const requestRes = await app.request(
      jsonRequest("/api/auth/request-password-reset", {
        email,
        redirectTo: RESET_PAGE,
      }),
      undefined,
      emailEnv,
    );
    expect(requestRes.status).toBe(200);
    expect(capture.sent).toHaveLength(1);

    const link = resetLink(capture.sent[0]);
    expect(link).not.toBeNull();
    const token = decodeURIComponent(link!.pathname.split("/").pop() ?? "");
    expect(token).toBeTruthy();

    const resetRes = await app.request(
      jsonRequest("/api/auth/reset-password", {
        token,
        newPassword: NEW_PASSWORD,
      }),
      undefined,
      emailEnv,
    );
    expect(resetRes.status).toBe(200);

    const oldSignInRes = await app.request(
      jsonRequest("/api/auth/sign-in/email", {
        email,
        password: PASSWORD,
      }),
      undefined,
      emailEnv,
    );
    expect(oldSignInRes.status).toBe(401);

    const signInRes = await app.request(
      jsonRequest("/api/auth/sign-in/email", {
        email,
        password: NEW_PASSWORD,
      }),
      undefined,
      emailEnv,
    );
    expect(signInRes.status).toBe(200);
    expect(signInRes.headers.getSetCookie().join(";")).toContain(
      "better-auth.session_token",
    );
  });

  test("repeated password reset requests hit the rate limit", async () => {
    const capture = installEmailCapture();
    const emailEnv = withEmail(capture.email);
    const email = uniqueEmail();
    await createVerifiedUser(email, emailEnv);
    capture.sent.length = 0;
    const ip = nextClientIp();
    const statuses: number[] = [];

    for (let attempt = 0; attempt < 10; attempt++) {
      const res = await app.request(
        jsonRequest(
          "/api/auth/request-password-reset",
          { email, redirectTo: RESET_PAGE },
          ip,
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
    // A rejected attempt must not send another email.
    expect(capture.sent.length).toBeLessThan(statuses.length);
  });
});

describe("password reset Turnstile", () => {
  test("a valid token sends the reset email", async () => {
    const capture = installEmailCapture();
    const captchaEnv = withCaptcha(capture.email);
    const email = uniqueEmail();
    await createVerifiedUser(email, withEmail(capture.email));
    capture.sent.length = 0;
    const calls = installTurnstileMock({
      success: true,
      hostname: "localhost",
    });

    const res = await app.request(
      captchaRequest(
        "/api/auth/request-password-reset",
        { email, redirectTo: RESET_PAGE },
        "valid-turnstile-token",
      ),
      undefined,
      captchaEnv,
    );

    expect(res.status).toBe(200);
    expect(capture.sent).toHaveLength(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toMatchObject({
      secret: TURNSTILE_SECRET,
      response: "valid-turnstile-token",
    });
  });

  test("a missing token is rejected and sends no email", async () => {
    const capture = installEmailCapture();
    const captchaEnv = withCaptcha(capture.email);
    const email = uniqueEmail();
    await createVerifiedUser(email, withEmail(capture.email));
    capture.sent.length = 0;
    const calls = installTurnstileMock({
      success: true,
      hostname: "localhost",
    });

    const res = await app.request(
      captchaRequest("/api/auth/request-password-reset", {
        email,
        redirectTo: RESET_PAGE,
      }),
      undefined,
      captchaEnv,
    );

    expect(res.status).toBe(400);
    expect(capture.sent).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  test("an invalid token is rejected and sends no email", async () => {
    const capture = installEmailCapture();
    const captchaEnv = withCaptcha(capture.email);
    const email = uniqueEmail();
    await createVerifiedUser(email, withEmail(capture.email));
    capture.sent.length = 0;
    const calls = installTurnstileMock({
      success: false,
      "error-codes": ["invalid-input-response"],
    });

    const res = await app.request(
      captchaRequest(
        "/api/auth/request-password-reset",
        { email, redirectTo: RESET_PAGE },
        "invalid-turnstile-token",
      ),
      undefined,
      captchaEnv,
    );

    expect(res.status).toBe(403);
    expect(capture.sent).toHaveLength(0);
    expect(calls).toHaveLength(1);
  });

  test("the native auth path does not require a token", async () => {
    const capture = installEmailCapture();
    const captchaEnv = withCaptcha(capture.email);
    const email = uniqueEmail();
    await createVerifiedUser(email, withEmail(capture.email));
    capture.sent.length = 0;
    const calls = installTurnstileMock({
      success: true,
      hostname: "localhost",
    });

    const res = await app.request(
      captchaRequest(
        "/api/xp-auth/request-password-reset",
        { email, redirectTo: RESET_PAGE },
        undefined,
        NATIVE_ORIGIN,
      ),
      undefined,
      captchaEnv,
    );

    expect(res.status).toBe(200);
    expect(capture.sent).toHaveLength(1);
    expect(calls).toHaveLength(0);
  });
});
