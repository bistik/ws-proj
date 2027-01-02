/**
 * Better Auth handler. It serves all endpoints under /api/auth, including
 * the OpenAPI reference at /api/auth/reference outside production.
 */

import { verifyPassword } from "better-auth/crypto";
import { Hono } from "hono";
import { buildAuth, type EmailState } from "../auth";
import type { Bindings } from "../bindings";
import { deleteUserByEmail } from "../db/auth/delete-user";
import { findCredentialUserByEmail } from "../db/auth/find-credential-user";
import { createDb } from "../db/db";

const authRoutes = new Hono<{ Bindings: Bindings }>();

const EMAIL_ERROR = "Could not send the verification email. Try again later.";

// Read the email address from a JSON request body.
async function readEmail(request: Request) {
  try {
    const body = await request.clone().json<{ email?: unknown }>();
    return typeof body.email === "string" ? body.email : null;
  } catch {
    return null;
  }
}

// Block an unverified password sign-in before Better Auth creates a session.
async function blockUnverifiedSignIn(request: Request, env: Bindings) {
  let body: { email?: unknown; password?: unknown };
  try {
    body = await request.clone().json();
  } catch {
    return null;
  }
  if (typeof body.email !== "string" || typeof body.password !== "string") {
    return null;
  }

  const row = await findCredentialUserByEmail(createDb(env.DB), body.email);
  if (
    !row?.password ||
    row.emailVerified ||
    (row.role !== "teacher" && row.role !== "admin")
  ) {
    return null;
  }

  const valid = await verifyPassword({
    hash: row.password,
    password: body.password,
  });
  if (!valid) {
    return null;
  }

  return Response.json(
    { message: "Email not verified. Verify your email before you sign in." },
    { status: 403 },
  );
}

// The web path keeps Turnstile. The mobile path omits it.
const AUTH_PATHS = [
  { basePath: "/api/auth", captcha: true },
  { basePath: "/api/xp-auth", captcha: false },
];

// Use /*, not /**. Hono 4.13 misroutes /** when a static and a
// parameter route are siblings under another prefix.
for (const { basePath, captcha } of AUTH_PATHS) {
  authRoutes.on(["POST", "GET"], `${basePath}/*`, async (c) => {
    const pathname = new URL(c.req.url).pathname;
    const isSignUp =
      c.req.method === "POST" && pathname === `${basePath}/sign-up/email`;
    const isEmailSignIn =
      c.req.method === "POST" && pathname === `${basePath}/sign-in/email`;
    const isSendVerification =
      c.req.method === "POST" &&
      pathname === `${basePath}/send-verification-email`;
    const isSetRole =
      c.req.method === "POST" &&
      pathname === `${basePath}/admin/set-role`;

    if (isEmailSignIn) {
      const blocked = await blockUnverifiedSignIn(c.req.raw, c.env);
      if (blocked) {
        return blocked;
      }
    }

    const signUpEmail = isSignUp ? await readEmail(c.req.raw) : null;
    const emailState: EmailState = { failed: false };
    const auth = buildAuth(c.env, c.req.url, emailState, {
      basePath,
      captcha,
    });
    // Reject a request from an admin to change their own role.
    if (isSetRole) {
      let body: { userId?: unknown } = {};
      try {
        body = await c.req.raw.clone().json();
      } catch {
        body = {};
      }
      if (body.userId !== undefined && typeof body.userId !== "string") {
        return c.json({ message: "Invalid user id." }, 400);
      }
      if (typeof body.userId === "string") {
        const session = await auth.api.getSession({
          headers: c.req.raw.headers,
        });
        if (session?.user.id === body.userId) {
          return c.json({ message: "You cannot change your own role." }, 403);
        }
      }
    }
    const response = await auth.handler(c.req.raw);
    if (isSignUp && emailState.failed) {
      // Remove the new account so the user can retry with the same email.
      if (signUpEmail) {
        await deleteUserByEmail(createDb(c.env.DB), signUpEmail);
      }
      return c.json({ message: EMAIL_ERROR }, 500);
    }
    if (isSendVerification && emailState.failed) {
      return c.json({ message: EMAIL_ERROR }, 500);
    }
    return response;
  });
}

export default authRoutes;
