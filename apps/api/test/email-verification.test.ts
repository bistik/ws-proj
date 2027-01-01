import { env } from "cloudflare:test";
import { afterEach, describe, expect, test, vi } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";
// Admin page that receives the user after the verification link.
const VERIFY_PAGE = `${ORIGIN}/verify-email`;
// Sender address for the fake email binding.
const EMAIL_FROM = "noreply@test.example";
const PASSWORD = "password123";

// One message that the fake email binding captures.
type CapturedEmail = {
  from?: unknown;
  to?: unknown;
  subject?: unknown;
  html?: string;
  text?: string;
};

// Fake email binding that records each send or fails like the provider.
function installEmailCapture(options: { fail?: boolean } = {}) {
  const sent: CapturedEmail[] = [];
  const send = async (message: CapturedEmail) => {
    if (options.fail) {
      throw new Error("email provider unavailable");
    }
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
    // Keep the self-contained test bindings.
    BETTER_AUTH_URL: BASE_URL,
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

// Find the verification link in the text or HTML body of one email.
function verificationLink(message: CapturedEmail) {
  const body = `${message.html ?? ""}\n${message.text ?? ""}`;
  const match = body.match(/https?:\/\/[^\s"'<>]*\/verify-email[^\s"'<>]*/);
  if (!match) {
    return null;
  }
  return new URL(match[0].replace(/&amp;/g, "&"));
}

// Build a JSON request with a trusted Origin header and a client IP.
function jsonRequest(path: string, body: unknown, ip: string) {
  return new Request(`${BASE_URL}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: ORIGIN,
      // Better Auth keys the rate limit by client IP. Each test uses its
      // own IP so the buckets stay independent.
      "x-forwarded-for": ip,
    },
    body: JSON.stringify(body),
  });
}

// Build a sign-up request that asks for the admin verification page.
function signUpRequest(email: string, ip: string, callbackURL = VERIFY_PAGE) {
  return jsonRequest(
    "/api/auth/sign-up/email",
    { name: "Verify Test", email, password: PASSWORD, callbackURL },
    ip,
  );
}

// Read the email_verified flag of one stored user.
async function emailVerified(email: string) {
  const row = await env.DB.prepare(
    "SELECT email_verified FROM user WHERE email = ?",
  )
    .bind(email)
    .first<{ email_verified: number }>();
  return row?.email_verified;
}

// Unique email per test. This keeps the tests independent of stored data.
function uniqueEmail() {
  return `verify-${crypto.randomUUID()}@example.com`;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("email verification on sign-up", () => {
  test("sign-up sends one verification email with a valid link", async () => {
    const capture = installEmailCapture();
    const email = uniqueEmail();

    const res = await app.request(
      signUpRequest(email, "10.0.10.1"),
      undefined,
      withEmail(capture.email),
    );

    expect(res.status).toBe(200);
    expect(capture.sent).toHaveLength(1);
    const message = capture.sent[0];
    expect(message.from).toBe(EMAIL_FROM);
    expect(recipients(message)).toContain(email);
    expect(String(message.subject)).toMatch(/verif/i);

    const link = verificationLink(message);
    expect(link).not.toBeNull();
    expect(link!.origin).toBe(BASE_URL);
    expect(link!.pathname).toBe("/api/auth/verify-email");
    expect(link!.searchParams.get("token")).toBeTruthy();
    expect(link!.searchParams.get("callbackURL")).toBe(VERIFY_PAGE);
  });

  test("an unverified teacher cannot sign in", async () => {
    const capture = installEmailCapture();
    const email = uniqueEmail();
    const emailEnv = withEmail(capture.email);

    const signUpRes = await app.request(
      signUpRequest(email, "10.0.10.2"),
      undefined,
      emailEnv,
    );
    expect(signUpRes.status).toBe(200);
    await env.DB.prepare("UPDATE user SET role = ? WHERE email = ?")
      .bind("teacher", email)
      .run();

    const res = await app.request(
      jsonRequest(
        "/api/auth/sign-in/email",
        { email, password: PASSWORD },
        "10.0.10.2",
      ),
      undefined,
      emailEnv,
    );

    expect(res.status).toBe(403);
    const body = await res.json<{ message?: string }>();
    expect(body.message).toMatch(/not verified/i);
    expect(res.headers.getSetCookie()).toHaveLength(0);
    expect(await emailVerified(email)).toBe(0);
  });

  test("opening the verification link verifies the email and allows sign-in", async () => {
    const capture = installEmailCapture();
    const email = uniqueEmail();
    const emailEnv = withEmail(capture.email);

    const signUpRes = await app.request(
      signUpRequest(email, "10.0.10.3"),
      undefined,
      emailEnv,
    );
    expect(signUpRes.status).toBe(200);
    expect(capture.sent).toHaveLength(1);
    const link = verificationLink(capture.sent[0]);
    expect(link).not.toBeNull();

    const verifyRes = await app.request(
      new Request(link!.href, { headers: { Origin: ORIGIN } }),
      undefined,
      emailEnv,
    );

    expect([302, 303]).toContain(verifyRes.status);
    expect(verifyRes.headers.get("location")).toBe(VERIFY_PAGE);
    expect(await emailVerified(email)).toBe(1);

    const signInRes = await app.request(
      jsonRequest(
        "/api/auth/sign-in/email",
        { email, password: PASSWORD },
        "10.0.10.3",
      ),
      undefined,
      emailEnv,
    );

    expect(signInRes.status).toBe(200);
    expect(signInRes.headers.getSetCookie().join(";")).toContain(
      "better-auth.session_token",
    );
  });

  test("an email delivery failure returns a safe error and removes the account", async () => {
    const capture = installEmailCapture({ fail: true });
    const email = uniqueEmail();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await app.request(
      signUpRequest(email, "10.0.10.4"),
      undefined,
      withEmail(capture.email),
    );

    expect(res.ok).toBe(false);
    expect(res.status).toBeGreaterThanOrEqual(400);
    // The raw provider error must not reach the client.
    expect(await res.text()).not.toContain("email provider unavailable");
    const logged = log.mock.calls
      .flat()
      .map((value) =>
        value instanceof Error ? `${value.message}` : String(value),
      )
      .join("\n");
    expect(logged).toContain("email provider unavailable");

    const row = await env.DB.prepare("SELECT id FROM user WHERE email = ?")
      .bind(email)
      .first();
    expect(row).toBeNull();

    // A retry with the same email must succeed.
    const retry = installEmailCapture();
    const retryRes = await app.request(
      signUpRequest(email, "10.0.10.4"),
      undefined,
      withEmail(retry.email),
    );
    expect(retryRes.status).toBe(200);
    expect(retry.sent).toHaveLength(1);
  });

  test("resending a verification email sends a new valid link", async () => {
    const capture = installEmailCapture();
    const email = uniqueEmail();
    const emailEnv = withEmail(capture.email);

    const signUpRes = await app.request(
      signUpRequest(email, "10.0.10.6"),
      undefined,
      emailEnv,
    );
    expect(signUpRes.status).toBe(200);
    expect(capture.sent).toHaveLength(1);

    const resendRes = await app.request(
      jsonRequest(
        "/api/auth/send-verification-email",
        { email, callbackURL: VERIFY_PAGE },
        "10.0.10.6",
      ),
      undefined,
      emailEnv,
    );
    expect(resendRes.status).toBe(200);
    expect(capture.sent).toHaveLength(2);

    const link = verificationLink(capture.sent[1]);
    expect(link).not.toBeNull();
    const verifyRes = await app.request(
      new Request(link!.href, { headers: { Origin: ORIGIN } }),
      undefined,
      emailEnv,
    );
    expect([302, 303]).toContain(verifyRes.status);
    expect(await emailVerified(email)).toBe(1);
  });

  test("a resend delivery failure returns a safe error and keeps the account", async () => {
    const capture = installEmailCapture();
    const email = uniqueEmail();
    const signUpRes = await app.request(
      signUpRequest(email, "10.0.10.7"),
      undefined,
      withEmail(capture.email),
    );
    expect(signUpRes.status).toBe(200);

    const failing = installEmailCapture({ fail: true });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await app.request(
      jsonRequest(
        "/api/auth/send-verification-email",
        { email, callbackURL: VERIFY_PAGE },
        "10.0.10.7",
      ),
      undefined,
      withEmail(failing.email),
    );

    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("email provider unavailable");
    const logged = log.mock.calls
      .flat()
      .map((value) =>
        value instanceof Error ? `${value.message}` : String(value),
      )
      .join("\n");
    expect(logged).toContain("email provider unavailable");
    expect(await emailVerified(email)).toBe(0);
  });

  test("repeated sign-up attempts hit the verification email rate limit", async () => {
    const capture = installEmailCapture();
    const emailEnv = withEmail(capture.email);
    const statuses: number[] = [];

    for (let attempt = 0; attempt < 10; attempt++) {
      const res = await app.request(
        signUpRequest(uniqueEmail(), "10.0.10.5"),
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
