/**
 * Version 1 of the users REST endpoints.
 *
 * This app is mounted at /api/v1/users by src/routes/v1/index.ts.
 * Every route requires a Better Auth session.
 */

import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import { listAcceptedFollowPeers } from "../../db/follow/get-follow";
import { listAcceptedAssignmentsByUser } from "../../db/track-assignment/get-track-assignment";
import { findUser, findUserDetail } from "../../db/user/find-user";
import { listUsers } from "../../db/user/list-users";
import { httpError } from "../../http-error";
import { assertPermission, type Env } from "./session";
import { ErrorSchema, IdParamsSchema } from "../../schemas/v1/worksheet";
import {
  UserDetailSchema,
  UserListQuerySchema,
  UserListSchema,
} from "../../schemas/v1/user";
import {
  FollowPeerListSchema,
} from "../../schemas/v1/follow";
import {
  UserTrackAssignmentListSchema,
} from "../../schemas/v1/track-assignment";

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
  summary: "List users with their roles",
  description:
    "Admin only. Search matches the name, the email, or both, " +
    "case-insensitively. Use searchField to pick name or email. " +
    "The default sort is by name, then id.",
  security,
  request: { query: UserListQuerySchema },
  responses: {
    200: {
      description: "One page of users with id, name, email, and role.",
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
    403: {
      description: "The admin role is required.",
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

const detailRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["users"],
  summary: "Return one user detail",
  description: "Admin only. Return id, name, email, and role.",
  security,
  request: { params: IdParamsSchema },
  responses: {
    200: {
      description: "One user with id, name, email, and role.",
      content: { "application/json": { schema: UserDetailSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    403: {
      description: "The admin role is required.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description: "The user does not exist.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

users.openapi(detailRoute, async (c) => {
  assertPermission(c, { user: ["get"] });
  const { id } = c.req.valid("param");
  const row = await findUserDetail(c.get("db"), id);
  if (!row) {
    throw httpError(404, "User not found");
  }
  return c.json(row, 200);
});

const followsRoute = createRoute({
  method: "get",
  path: "/{id}/follows",
  tags: ["users"],
  summary: "List the accepted follows of one user",
  description: "Admin only. Return the accepted follow peers of one user.",
  security,
  request: { params: IdParamsSchema },
  responses: {
    200: {
      description: "The accepted follow peers.",
      content: { "application/json": { schema: FollowPeerListSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    403: {
      description: "The admin role is required.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description: "The user does not exist.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

users.openapi(followsRoute, async (c) => {
  assertPermission(c, { follow: ["list"] });
  const { id } = c.req.valid("param");
  const db = c.get("db");
  if (!(await findUser(db, id))) {
    throw httpError(404, "User not found");
  }
  const follows = await listAcceptedFollowPeers(db, id);
  return c.json({ follows }, 200);
});

const tracksRoute = createRoute({
  method: "get",
  path: "/{id}/tracks",
  tags: ["users"],
  summary: "List the accepted tracks of one user",
  description:
    "Admin only. Return accepted non-deleted assignments of one user.",
  security,
  request: { params: IdParamsSchema },
  responses: {
    200: {
      description: "The accepted track assignments.",
      content: {
        "application/json": { schema: UserTrackAssignmentListSchema },
      },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    403: {
      description: "The admin role is required.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description: "The user does not exist.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

users.openapi(tracksRoute, async (c) => {
  assertPermission(c, { track: ["read-all"] });
  const { id } = c.req.valid("param");
  const db = c.get("db");
  if (!(await findUser(db, id))) {
    throw httpError(404, "User not found");
  }
  const rows = await listAcceptedAssignmentsByUser(db, id);
  return c.json(
    {
      assignments: rows.map((row) => ({
        id: row.id,
        trackId: row.trackId,
        trackTitle: row.trackTitle,
        status: "accepted" as const,
        isActive: row.isActive,
      })),
    },
    200,
  );
});

export default users;
