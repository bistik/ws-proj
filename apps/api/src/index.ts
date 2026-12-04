/**
 * Entry point of the API worker.
 *
 * This file only sets up the Hono app and mounts the routes. The routes
 * live in src/routes. The database queries live in src/db/worksheet.
 * The zod schemas live in src/schemas.
 */

import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import type { Bindings } from "./bindings";
import routes from "./routes";
import { parseTrustedOrigins } from "./utils/origins";

const app = new Hono<{ Bindings: Bindings }>();

// The admin app calls this API from the browser, cross-origin with
// credentials. Allow the trusted frontend origins to read responses.
app.use(
  "*",
  cors({
    origin: (origin, c) =>
      parseTrustedOrigins(c.env).includes(origin) ? origin : undefined,
    credentials: true,
  }),
);

// Global error handler
app.onError((err, c) => {
  // Expected HTTPExceptions are normal traffic, not defects. Log only
  // status 500 and above. A 401 or 404 must not fill the logs.
  if (err instanceof HTTPException) {
    if (err.status >= 500) {
      console.error(`[Error] ${c.req.method} ${c.req.url}:`, err);
    }
    return err.getResponse();
  }

  // Unexpected error. Log it and hide the details from the client.
  console.error(`[Error] ${c.req.method} ${c.req.url}:`, err);
  return c.json({ error: "Internal Server Error" }, 500);
});

// Test endpoint only. Remove later.
app.get("/", (c) => c.json({ message: "Hello world" }));

// All API routes.
app.route("/", routes);

export default app;
