/**
 * The shared Drizzle instance of this API.
 *
 * The session middleware of the version 1 API creates one instance per
 * request and stores it in the Hono context. The db functions of this
 * folder take the instance as their first argument. All modules import
 * the Db type from this file, not from a domain module.
 */

import { drizzle } from "drizzle-orm/d1";

// D1-backed Drizzle instance.
export type Db = ReturnType<typeof drizzle>;

// Create one Drizzle instance for one D1 database binding. Call this
// once per request.
export function createDb(d1: D1Database): Db {
  return drizzle(d1);
}
