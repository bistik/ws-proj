/**
 * Entry point of the API worker.
 *
 * This file only sets up the Hono app and mounts the routes. The routes
 * live in src/routes. The database queries live in src/db/worksheet.
 * The zod schemas live in src/schemas.
 */

import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { Bindings } from "./bindings";
import routes from "./routes";

const app = new Hono<{ Bindings: Bindings }>();

// Global error handler
app.onError((err, c) => {
  // Always log the error to the console
  console.error(`[Error] ${c.req.method} ${c.req.url}:`, err);

  // Handle expected HTTPExceptions cleanly
  if (err instanceof HTTPException) {
    return err.getResponse();
  }

  // Return a generic 500 response for unexpected errors
  return c.json({ error: "Internal Server Error" }, 500);
});

// Test endpoint only. Remove later.
app.get("/", (c) => c.json({ message: "Hello world" }));

// All API routes.
app.route("/", routes);

export default app;
