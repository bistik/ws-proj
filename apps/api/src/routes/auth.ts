/**
 * Better Auth handler. It serves all endpoints under /api/auth, including
 * the OpenAPI reference at /api/auth/reference outside production.
 */

import { Hono } from "hono";
import { buildAuth } from "../auth";
import type { Bindings } from "../bindings";

const authRoutes = new Hono<{ Bindings: Bindings }>();

// Use /*, not /**. Hono 4.13 misroutes /** when a static and a
// parameter route are siblings under another prefix.
authRoutes.on(["POST", "GET"], "/api/auth/*", (c) => {
  const auth = buildAuth(c.env, c.req.url);
  return auth.handler(c.req.raw);
});

export default authRoutes;
