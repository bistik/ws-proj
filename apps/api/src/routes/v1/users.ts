/**
 * Version 1 of the users REST endpoints.
 *
 * This app is mounted at /api/v1/users by src/routes/v1/index.ts.
 * Every route requires a Better Auth session.
 */

import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import { listUsers } from "../../db/user/list-users";
import { assertPermission, type Env } from "./session";
import { ErrorSchema } from "../../schemas/v1/worksheet";
import {
  UserListQuerySchema,
  UserListSchema,
} from "../../schemas/v1/user";

const users = new OpenAPIHono<Env>();

// Both security schemes below are defined in src/routes/index.ts.
// A request must satisfy bearerAuth or cookieAuth.
const security: Array<Record<string, string[]>> = [
  { bearerAuth: [] },
  { cookieAuth: [] },
];

const listRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["users"],
  summary: "List users for the assignment picker",
  description:
    "Admin only. Search matches the name, the email, or both, " +
    "case-insensitively. Use searchField to pick name or email. " +
    "The default sort is by name, then id.",
  security,
  request: { query: UserListQuerySchema },
  responses: {
    200: {
      description: "One page of users with only id, name, and email.",
      content: { "application/json": { schema: UserListSchema } },
    },
    400: {
      description: "The query values are invalid.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

users.openapi(listRoute, async (c) => {
  assertPermission(c, { user: ["list"] });
  const { page, limit, search, searchField } = c.req.valid("query");
  const db = c.get("db");
  const { rows, total } = await listUsers(db, {
    page,
    limit,
    search,
    searchField,
  });
  return c.json({ users: rows, page, limit, total }, 200);
});

export default users;
