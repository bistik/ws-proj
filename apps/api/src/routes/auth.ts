/**
 * Better Auth handler. It serves all endpoints under /api/auth, including
 * the OpenAPI reference at /api/auth/reference outside production.
 */

import { verifyPassword } from "better-auth/crypto";
import { Hono } from "hono";
import { buildAuth, type EmailState } from "../auth";
import type { Bindings } from "../bindings";

const authRoutes = new Hono<{ Bindings: Bindings }>();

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

  const row = await env.DB.prepare(
    `SELECT user.email_verified AS emailVerified, account.password AS password
     FROM user
     JOIN account ON account.user_id = user.id
     WHERE user.email = ? AND account.provider_id = 'credential'`,
  )
    .bind(body.email.toLowerCase())
    .first<{ emailVerified: number; password: string | null }>();
  if (!row?.password || row.emailVerified) {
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

// Use /*, not /**. Hono 4.13 misroutes /** when a static and a
// parameter route are siblings under another prefix.
authRoutes.on(["POST", "GET"], "/api/auth/*", async (c) => {
  const pathname = new URL(c.req.url).pathname;
  const isSignUp =
    c.req.method === "POST" && pathname === "/api/auth/sign-up/email";
  const isEmailSignIn =
    c.req.method === "POST" && pathname === "/api/auth/sign-in/email";

  if (isEmailSignIn) {
    const blocked = await blockUnverifiedSignIn(c.req.raw, c.env);
    if (blocked) {
      return blocked;
    }
  }

  const emailState: EmailState = { failed: false };
  const auth = buildAuth(c.env, c.req.url, emailState);
  const response = await auth.handler(c.req.raw);
  if (isSignUp && emailState.failed) {
    return c.json(
      { message: "Could not send the verification email. Try again later." },
      500,
    );
  }
  return response;
});

export default authRoutes;
