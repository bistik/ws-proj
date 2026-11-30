import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { createAuth } from "./auth";
import type { Bindings } from "./bindings";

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

// Better Auth handler. It serves all endpoints under /api/auth.
app.on(["POST", "GET"], "/api/auth/**", (c) => {
  // Use the configured URL. If it is absent, use the request origin.
  const baseURL = c.env.BETTER_AUTH_URL ?? new URL(c.req.url).origin;
  const auth = createAuth(c.env, baseURL);
  return auth.handler(c.req.raw);
});

app.get("/", async (c) => {
  try {
    let { results } = await c.env.DB.prepare("SELECT * FROM settings").run();
    return c.json(results);
  } catch (e) {
    console.error(e);
    return c.json({ err: "Failed to query D1" }, 500);
  }
});

export default app;
