import { env } from "cloudflare:test";
import { afterEach, describe, expect, test, vi } from "vitest";
import app from "../src/index";

// Trusted origins declared in vitest.config.ts and wrangler.jsonc.
const ORIGIN = "http://localhost:3000";
const XP_WEB_ORIGIN = "https://xp.icecreambat.com";
const NATIVE_ORIGIN = "xp://";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";
const EMAIL_FROM = "noreply@test.example";
const PASSWORD = "password123";

type CapturedEmail = {
  from?: unknown;
  to?: unknown;
  subject?: unknown;
  html?: string;
  text?: string;
};

type AuthPath = {
  basePath: string;
  origin: string;
};

const AUTH_PATHS: AuthPath[] = [
  { basePath: "/api/auth", origin: ORIGIN },
  { basePath: "/api/xp-auth", origin: NATIVE_ORIGIN },
];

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
function withEmail(
  email: Cloudflare.Env["EMAIL"],
  overrides: Partial<Cloudflare.Env> = {},
) {
  return {
    ...env,
    EMAIL: email,
    EMAIL_FROM,
    BETTER_AUTH_URL: BASE_URL,
    TURNSTILE_SECRET_KEY: "",
    ...overrides,
  } as Cloudflare.Env;
}

// Give each auth request its own client IP so rate limit buckets stay separate.
let requestCounter = 0;
function nextClientIp() {
  requestCounter += 1;
  return `10.40.${Math.floor(requestCounter / 250)}.${(requestCounter % 250) + 1}`;
}

// Build a JSON request with an Origin header and optional extra headers.
function jsonRequest(
  path: string,
  method: string,
  origin: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  return new Request(`${BASE_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      "x-forwarded-for": nextClientIp(),
      ...headers,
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

// Build a sign-up request for one auth path.
function signUpRequest(
  path: AuthPath,
  email: string,
  callbackURL?: string,
) {
  return jsonRequest(
    `${path.basePath}/sign-up/email`,
    "POST",
    path.origin,
    {
      name: "Verification role test",
      email,
      password: PASSWORD,
      ...(callbackURL ? { callbackURL } : {}),
    },
  );
}

// Build a sign-in request for one auth path.
function signInRequest(path: AuthPath, email: string) {
  return jsonRequest(`${path.basePath}/sign-in/email`, "POST", path.origin, {
    email,
    password: PASSWORD,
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

// Set the role of one stored user.
async function setRole(email: string, role: string) {
  await env.DB.prepare("UPDATE user SET role = ? WHERE email = ?")
    .bind(role, email)
    .run();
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

afterEach(() => {
  vi.restoreAllMocks();
});

describe("role-based email verification", () => {
  test("allows an unverified user to sign in on both auth paths", async () => {
    const capture = installEmailCapture();
    const email = uniqueEmail("unverified-user");
    const emailEnv = withEmail(capture.email);

    const signUpRes = await app.request(
      signUpRequest(AUTH_PATHS[0], email),
      undefined,
      emailEnv,
    );
    expect(signUpRes.status).toBe(200);
    expect((await findUser(email))?.email_verified).toBe(0);

    for (const path of AUTH_PATHS) {
      const res = await app.request(
        signInRequest(path, email),
        undefined,
        emailEnv,
      );

      expect(res.status, path.basePath).toBe(200);
      const body = await res.json<{
        user: { email: string; role?: string };
        token: string;
      }>();
      expect(body.user.email).toBe(email);
      expect(body.user.role).toBe("user");
      expect(body.token).toBeTruthy();
      expect(cookieHeader(res)).toContain("better-auth.session_token");
    }
  });

  test("allows an unverified user to sign in again after signing out", async () => {
    const capture = installEmailCapture();
    const email = uniqueEmail("unverified-signout");
    const emailEnv = withEmail(capture.email);
    const xpPath = AUTH_PATHS[1];

    const signUpRes = await app.request(
      signUpRequest(xpPath, email),
      undefined,
      emailEnv,
    );
    expect(signUpRes.status).toBe(200);
    const signUpBody = await signUpRes.json<{ token: string }>();

    const signOutRes = await app.request(
      jsonRequest(
        `${xpPath.basePath}/sign-out`,
        "POST",
        xpPath.origin,
        {},
        {
          Authorization: `Bearer ${signUpBody.token}`,
          Cookie: cookieHeader(signUpRes),
        },
      ),
      undefined,
      emailEnv,
    );
    expect(signOutRes.status).toBe(200);

    const res = await app.request(
      signInRequest(xpPath, email),
      undefined,
      emailEnv,
    );
    expect(res.status).toBe(200);
    const body = await res.json<{ user: { email: string } }>();
    expect(body.user.email).toBe(email);
  });

  test("rejects an unverified teacher sign-in with HTTP 403", async () => {
    const capture = installEmailCapture();
    const email = uniqueEmail("unverified-teacher");
    const emailEnv = withEmail(capture.email);

    const signUpRes = await app.request(
      signUpRequest(AUTH_PATHS[0], email),
      undefined,
      emailEnv,
    );
    expect(signUpRes.status).toBe(200);
    await setRole(email, "teacher");

    for (const path of AUTH_PATHS) {
      const res = await app.request(
        signInRequest(path, email),
        undefined,
        emailEnv,
      );

      expect(res.status, path.basePath).toBe(403);
      const body = await res.json<{ message?: string }>();
      expect(body.message).toMatch(/not verified/i);
      expect(res.headers.getSetCookie()).toHaveLength(0);
    }
    expect((await findUser(email))?.email_verified).toBe(0);
  });

  test("rejects an unverified admin sign-in with HTTP 403", async () => {
    const capture = installEmailCapture();
    const email = uniqueEmail("unverified-admin");
    const emailEnv = withEmail(capture.email);

    const signUpRes = await app.request(
      signUpRequest(AUTH_PATHS[0], email),
      undefined,
      emailEnv,
    );
    expect(signUpRes.status).toBe(200);
    await setRole(email, "admin");

    for (const path of AUTH_PATHS) {
      const res = await app.request(
        signInRequest(path, email),
        undefined,
        emailEnv,
      );

      expect(res.status, path.basePath).toBe(403);
      const body = await res.json<{ message?: string }>();
      expect(body.message).toMatch(/not verified/i);
      expect(res.headers.getSetCookie()).toHaveLength(0);
    }
    expect((await findUser(email))?.email_verified).toBe(0);
  });

  test("rejects an unverified user promoted to teacher from the v1 API", async () => {
    const capture = installEmailCapture();
    const email = uniqueEmail("promoted-teacher");
    const emailEnv = withEmail(capture.email);

    const signUpRes = await app.request(
      signUpRequest(AUTH_PATHS[0], email),
      undefined,
      emailEnv,
    );
    expect(signUpRes.status).toBe(200);
    const signUpBody = await signUpRes.json<{
      token: string;
      user: { id: string };
    }>();

    const listRequest = () =>
      new Request(`${BASE_URL}/api/v1/worksheets`, {
        headers: {
          Origin: ORIGIN,
          Authorization: `Bearer ${signUpBody.token}`,
        },
      });

    const before = await app.request(listRequest(), undefined, emailEnv);
    expect(before.status).toBe(200);

    await setRole(email, "teacher");

    const after = await app.request(listRequest(), undefined, emailEnv);
    expect(after.status).toBe(403);
  });

  test("allows a verified teacher and admin to sign in on both auth paths", async () => {
    const capture = installEmailCapture();
    const emailEnv = withEmail(capture.email);

    for (const role of ["teacher", "admin"]) {
      const email = uniqueEmail(`verified-${role}`);
      const signUpRes = await app.request(
        signUpRequest(AUTH_PATHS[0], email),
        undefined,
        emailEnv,
      );
      expect(signUpRes.status, role).toBe(200);
      await env.DB.prepare(
        "UPDATE user SET role = ?, email_verified = 1 WHERE email = ?",
      )
        .bind(role, email)
        .run();

      for (const path of AUTH_PATHS) {
        const res = await app.request(
          signInRequest(path, email),
          undefined,
          emailEnv,
        );

        expect(res.status, `${role} ${path.basePath}`).toBe(200);
        const body = await res.json<{
          user: { email: string; role?: string };
          token: string;
        }>();
        expect(body.user.email).toBe(email);
        expect(body.user.role).toBe(role);
        expect(body.token).toBeTruthy();
      }
    }
  });

  test("sends one verification email on both auth paths at sign-up", async () => {
    for (const path of AUTH_PATHS) {
      const capture = installEmailCapture();
      const email = uniqueEmail("one-email");
      const emailEnv = withEmail(capture.email);

      const res = await app.request(
        signUpRequest(path, email),
        undefined,
        emailEnv,
      );

      expect(res.status, path.basePath).toBe(200);
      expect(capture.sent, path.basePath).toHaveLength(1);
      expect(String(capture.sent[0].subject)).toMatch(/verif/i);
      const link = verificationLink(capture.sent[0]);
      expect(link).not.toBeNull();
      expect(link!.pathname).toBe(`${path.basePath}/verify-email`);
    }
  });

  test("removes the account and returns a safe error when verification email delivery fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    for (const path of AUTH_PATHS) {
      const capture = installEmailCapture({ fail: true });
      const email = uniqueEmail("email-failure");
      const emailEnv = withEmail(capture.email);

      const res = await app.request(
        signUpRequest(path, email),
        undefined,
        emailEnv,
      );

      expect(res.ok, path.basePath).toBe(false);
      expect(res.status, path.basePath).toBeGreaterThanOrEqual(400);
      expect(await res.text()).not.toContain("email provider unavailable");
      expect(await findUser(email), path.basePath).toBeNull();
    }

    const logged = log.mock.calls
      .flat()
      .map((value) =>
        value instanceof Error ? `${value.message}` : String(value),
      )
      .join("\n");
    expect(logged).toContain("email provider unavailable");
  });

  test("verifies an email with admin and xp callback URLs", async () => {
    const capture = installEmailCapture();
    const emailEnv = withEmail(capture.email, {
      BETTER_AUTH_TRUSTED_ORIGINS:
        "http://localhost:3000,https://xp.icecreambat.com,xp://",
    });

    const cases = [
      {
        path: AUTH_PATHS[0],
        callbackURL: `${ORIGIN}/verify-email`,
      },
      {
        path: AUTH_PATHS[1],
        callbackURL: `${XP_WEB_ORIGIN}/verify-email`,
      },
      {
        path: AUTH_PATHS[1],
        callbackURL: NATIVE_ORIGIN,
      },
    ];

    for (const { path, callbackURL } of cases) {
      const email = uniqueEmail("callback");
      const before = capture.sent.length;

      const signUpRes = await app.request(
        signUpRequest(path, email, callbackURL),
        undefined,
        emailEnv,
      );
      expect(signUpRes.status, callbackURL).toBe(200);
      expect(capture.sent, callbackURL).toHaveLength(before + 1);

      const link = verificationLink(capture.sent[before]);
      expect(link).not.toBeNull();
      expect(link!.pathname).toBe(`${path.basePath}/verify-email`);
      expect(link!.searchParams.get("callbackURL")).toBe(callbackURL);

      const verifyRes = await app.request(
        new Request(link!.href, {
          headers: { Origin: path.origin },
        }),
        undefined,
        emailEnv,
      );

      expect([302, 303], callbackURL).toContain(verifyRes.status);
      expect(verifyRes.headers.get("location"), callbackURL).toBe(
        callbackURL,
      );
      expect((await findUser(email))?.email_verified, callbackURL).toBe(1);
    }
  });
});
