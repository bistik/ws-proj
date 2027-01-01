// Development-only helpers for static files, badge reset, and user roles.
// Each helper answers 404 unless ENVIRONMENT is development or test.

import { roles } from "@ws-proj/auth-permissions";
import { Hono } from "hono";
import type { Bindings } from "../bindings";
import { httpError } from "../http-error";

const devRoutes = new Hono<{ Bindings: Bindings }>();

// Reject every helper outside development and test.
function assertDev(env: Bindings) {
  if (env.ENVIRONMENT !== "development" && env.ENVIRONMENT !== "test") {
    throw httpError(404, "Not Found");
  }
}

devRoutes.post("/api/dev/reset-badges", async (c) => {
  assertDev(c.env);
  // Child tables first, so the foreign keys stay valid.
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM badge_setting"),
    c.env.DB.prepare("DELETE FROM badge_earning"),
    c.env.DB.prepare("DELETE FROM badge"),
  ]);
  return c.body(null, 204);
});

// Set the role of one user, so e2e tests can use privileged routes.
devRoutes.post("/api/dev/set-user-role", async (c) => {
  assertDev(c.env);
  let body: { userId?: unknown; role?: unknown };
  try {
    body = await c.req.json<{ userId?: unknown; role?: unknown }>();
  } catch {
    throw httpError(400, "Invalid JSON body");
  }
  if (
    typeof body.userId !== "string" ||
    typeof body.role !== "string" ||
    !Object.hasOwn(roles, body.role)
  ) {
    throw httpError(400, "Invalid user id or role");
  }
  const result = await c.env.DB.prepare(
    "UPDATE user SET role = ? WHERE id = ?",
  )
    .bind(body.role, body.userId)
    .run();
  if (!result.meta.changes) {
    throw httpError(404, "User not found");
  }
  return c.body(null, 204);
});

// Mark one user as email verified, for e2e tests with verified accounts.
devRoutes.post("/api/dev/verify-user", async (c) => {
  assertDev(c.env);
  let body: { userId?: unknown };
  try {
    body = await c.req.json<{ userId?: unknown }>();
  } catch {
    throw httpError(400, "Invalid JSON body");
  }
  if (typeof body.userId !== "string") {
    throw httpError(400, "Invalid user id");
  }
  const result = await c.env.DB.prepare(
    "UPDATE user SET email_verified = 1 WHERE id = ?",
  )
    .bind(body.userId)
    .run();
  if (!result.meta.changes) {
    throw httpError(404, "User not found");
  }
  return c.body(null, 204);
});

devRoutes.get("/api/dev/static/*", async (c) => {
  assertDev(c.env);
  const key = c.req.path.slice("/api/dev/static/".length);
  if (!key) {
    throw httpError(404, "Not Found");
  }
  const object = await c.env.STATIC_BUCKET.get(key);
  if (!object) {
    throw httpError(404, "Not Found");
  }
  const headers = new Headers();
  const contentType = object.httpMetadata?.contentType;
  if (contentType) {
    headers.set("content-type", contentType);
  }
  const cacheControl = object.httpMetadata?.cacheControl;
  if (cacheControl) {
    headers.set("cache-control", cacheControl);
  }
  return new Response(object.body, { headers });
});

export default devRoutes;
