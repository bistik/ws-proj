/**
 * The session middleware of the version 1 API.
 *
 * The middleware runs once per request before every version 1 handler. It
 * rejects a request without a Better Auth session, stores the user id, the
 * role, the admin flag, and the Drizzle instance in the Hono context, and
 * exposes the permission helper used by the authoring and admin routes.
 */

import { roles } from "@ws-proj/auth-permissions";
import type { Context, MiddlewareHandler } from "hono";
import { buildAuth } from "../../auth";
import type { Bindings } from "../../bindings";
import { createDb, type Db } from "../../db/db";
import { httpError } from "../../http-error";

// Hono environment of the version 1 API. Bindings come from the
// worker. The session middleware sets every variable on each request.
export type Env = {
  Bindings: Bindings;
  Variables: {
    // Id of the authenticated user. Set by the session middleware.
    userId: string;
    // Role of the authenticated user. Set by the session middleware.
    role: string;
    // True when the role is admin. Set by the session middleware.
    isAdmin: boolean;
    // Drizzle instance of this request. Set by the session middleware.
    db: Db;
  };
};

// A permission request in the shape of the shared access definition.
export type Permission = Record<string, string[]>;

// Reject a request without a session. Otherwise store the actor context.
export const requireSession: MiddlewareHandler<Env> = async (c, next) => {
  const auth = buildAuth(c.env, c.req.url);
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session) {
    throw httpError(401, "Unauthorized");
  }
  const role = (session.user as { role?: string }).role ?? "user";
  c.set("userId", session.user.id);
  c.set("role", role);
  c.set("isAdmin", role === "admin");
  c.set("db", createDb(c.env.DB));
  await next();
};

// Check one permission request against the shared role definition.
export function hasPermission(role: string, permission: Permission): boolean {
  const roleDefinition = roles[role as keyof typeof roles] as
    | { authorize: (request: Permission) => { success: boolean } }
    | undefined;
  if (!roleDefinition) {
    return false;
  }
  return roleDefinition.authorize(permission).success;
}

// Throw 403 when the authenticated role lacks the permission.
export function assertPermission(c: Context<Env>, permission: Permission) {
  if (!hasPermission(c.get("role"), permission)) {
    throw httpError(403, "Forbidden");
  }
}
