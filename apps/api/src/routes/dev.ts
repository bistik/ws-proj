/**
 * Development-only static files from the public R2 bucket.
 *
 * Serves /api/dev/static/<key> when ENVIRONMENT is "development" or
 * "test". Returns 404 in production.
 */

import { Hono } from "hono";
import type { Bindings } from "../bindings";
import { httpError } from "../http-error";

const devRoutes = new Hono<{ Bindings: Bindings }>();

devRoutes.post("/api/dev/reset-badges", async (c) => {
  if (c.env.ENVIRONMENT !== "development" && c.env.ENVIRONMENT !== "test") {
    throw httpError(404, "Not Found");
  }
  // Child tables first, so the foreign keys stay valid.
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM badge_setting"),
    c.env.DB.prepare("DELETE FROM badge_earning"),
    c.env.DB.prepare("DELETE FROM badge"),
  ]);
  return c.body(null, 204);
});

devRoutes.get("/api/dev/static/*", async (c) => {
  if (c.env.ENVIRONMENT !== "development" && c.env.ENVIRONMENT !== "test") {
    throw httpError(404, "Not Found");
  }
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
