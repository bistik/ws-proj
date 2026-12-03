/**
 * The session middleware of the version 1 API.
 *
 * The middleware runs once per request before every worksheet and
 * question handler. It rejects a request without a Better Auth session,
 * stores the user id in the Hono context, and creates the Drizzle
 * instance of the request. Every handler reads both with c.get, so no
 * handler builds its own instance and no request authenticates twice.
 *
 * src/routes/v1/index.ts registers this middleware for the worksheets
 * paths. The routers below register no own middleware.
 */

import type { MiddlewareHandler } from "hono";
import { buildAuth } from "../../auth";
import type { Bindings } from "../../bindings";
import { createDb, type Db } from "../../db/db";
import { httpError } from "../../http-error";

// Hono environment of the version 1 API. Bindings come from the
// worker. The session middleware sets both variables on every request.
export type Env = {
  Bindings: Bindings;
  Variables: {
    // Id of the authenticated user. Set by the session middleware.
    userId: string;
    // Drizzle instance of this request. Set by the session middleware.
    db: Db;
  };
};

// Reject a request without a session. Otherwise store the user id and
// create the Drizzle instance of this request.
export const requireSession: MiddlewareHandler<Env> = async (c, next) => {
  const auth = buildAuth(c.env, c.req.url);
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session) {
    throw httpError(401, "Unauthorized");
  }
  c.set("userId", session.user.id);
  c.set("db", createDb(c.env.DB));
  await next();
};
