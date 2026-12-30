/**
 * Version 1 of the follows REST endpoints.
 *
 * A follow starts as a pending request. Accepting it makes the follow
 * mutual. Declining, canceling, or unfollowing deletes the row.
 */

import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import {
  acceptFollowRequest,
  cancelFollowRequest,
  declineFollowRequest,
  deleteAcceptedFollowForParticipant,
  deleteAnyFollow,
  insertFollowRequest,
} from "../../db/follow/mutate-follow";
import {
  findFollowByPair,
  listAcceptedPeers,
  listAllFollows,
  listIncomingRequests,
  listOutgoingRequests,
  type FollowRow,
} from "../../db/follow/get-follow";
import { findUser } from "../../db/user/find-user";
import { httpError } from "../../http-error";
import { assertPermission, type Env } from "./session";
import { ErrorSchema, IdParamsSchema } from "../../schemas/v1/worksheet";
import {
  CreateFollowRequestInputSchema,
  FollowersListSchema,
  FollowingListSchema,
  FollowListQuerySchema,
  FollowListSchema,
  FollowRequestsListSchema,
  FollowSchema,
} from "../../schemas/v1/follow";

const follows = new OpenAPIHono<Env>();

// Both security schemes below are defined in src/routes/index.ts.
// A request must satisfy bearerAuth or cookieAuth.
const security: Array<Record<string, string[]>> = [
  { bearerAuth: [] },
  { cookieAuth: [] },
];

// Throw 404 for a missing or hidden follow resource.
const notFound = () => httpError(404, "Follow request not found");

// Convert one follow row to JSON.
function toFollowJson(row: FollowRow) {
  return {
    id: row.id,
    requesterId: row.requesterId,
    addresseeId: row.addresseeId,
    status: row.acceptedAt ? ("accepted" as const) : ("pending" as const),
    acceptedAt: row.acceptedAt ? row.acceptedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

// Detect a duplicate pair from the expression unique index.
function isDuplicateFollow(error: unknown): boolean {
  let current: unknown = error;
  while (current instanceof Error) {
    if (
      current.message.includes("UNIQUE constraint failed") &&
      current.message.includes("follow")
    ) {
      return true;
    }
    current = current.cause;
  }
  return false;
}

const listAllRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["follows"],
  summary: "List all follows",
  description: "Admin only. Lists pending and accepted follows.",
  security,
  request: { query: FollowListQuerySchema },
  responses: {
    200: {
      description: "One page of follows.",
      content: { "application/json": { schema: FollowListSchema } },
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
      description: "The authenticated user is not an admin.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

follows.openapi(listAllRoute, async (c) => {
  assertPermission(c, { follow: ["list"] });
  const { page, limit, order } = c.req.valid("query");
  const { rows, total } = await listAllFollows(c.get("db"), {
    page,
    limit,
    order,
  });
  return c.json(
    {
      follows: rows.map(toFollowJson),
      page,
      limit,
      total,
    },
    200,
  );
});

const incomingRoute = createRoute({
  method: "get",
  path: "/requests/incoming",
  tags: ["follows"],
  summary: "List incoming pending follow requests",
  security,
  responses: {
    200: {
      description: "The pending incoming requests of the caller.",
      content: {
        "application/json": { schema: FollowRequestsListSchema },
      },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

follows.openapi(incomingRoute, async (c) => {
  assertPermission(c, { follow: ["read"] });
  const rows = await listIncomingRequests(c.get("db"), c.get("userId"));
  return c.json({ requests: rows.map(toFollowJson) }, 200);
});

const outgoingRoute = createRoute({
  method: "get",
  path: "/requests/outgoing",
  tags: ["follows"],
  summary: "List outgoing pending follow requests",
  security,
  responses: {
    200: {
      description: "The pending outgoing requests of the caller.",
      content: {
        "application/json": { schema: FollowRequestsListSchema },
      },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

follows.openapi(outgoingRoute, async (c) => {
  assertPermission(c, { follow: ["read"] });
  const rows = await listOutgoingRequests(c.get("db"), c.get("userId"));
  return c.json({ requests: rows.map(toFollowJson) }, 200);
});

const followersRoute = createRoute({
  method: "get",
  path: "/followers",
  tags: ["follows"],
  summary: "List accepted mutual followers",
  security,
  responses: {
    200: {
      description: "The accepted mutual followers of the caller.",
      content: { "application/json": { schema: FollowersListSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

follows.openapi(followersRoute, async (c) => {
  assertPermission(c, { follow: ["read"] });
  const followers = await listAcceptedPeers(c.get("db"), c.get("userId"));
  return c.json({ followers }, 200);
});

const followingRoute = createRoute({
  method: "get",
  path: "/following",
  tags: ["follows"],
  summary: "List accepted mutual following",
  security,
  responses: {
    200: {
      description: "The accepted mutual following of the caller.",
      content: { "application/json": { schema: FollowingListSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

follows.openapi(followingRoute, async (c) => {
  assertPermission(c, { follow: ["read"] });
  const following = await listAcceptedPeers(c.get("db"), c.get("userId"));
  return c.json({ following }, 200);
});

const createRequestRoute = createRoute({
  method: "post",
  path: "/requests",
  tags: ["follows"],
  summary: "Send a follow request",
  description:
    "Creates one pending request and one follow_request notification " +
    "for the addressee. A self-follow is rejected with 400. A repeat " +
    "active request in either direction is rejected with 409.",
  security,
  request: {
    body: {
      required: true,
      content: {
        "application/json": { schema: CreateFollowRequestInputSchema },
      },
    },
  },
  responses: {
    201: {
      description: "The pending follow request.",
      content: { "application/json": { schema: FollowSchema } },
    },
    400: {
      description: "The addressee is the caller.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description: "The addressee does not exist.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    409: {
      description: "An active follow already exists for the pair.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

follows.openapi(createRequestRoute, async (c) => {
  assertPermission(c, { follow: ["request"] });
  const { addresseeId } = c.req.valid("json");
  const db = c.get("db");
  const requesterId = c.get("userId");
  if (addresseeId === requesterId) {
    throw httpError(400, "Cannot follow yourself");
  }
  const addressee = await findUser(db, addresseeId);
  if (!addressee) {
    throw httpError(404, "User not found");
  }
  const existing = await findFollowByPair(db, requesterId, addresseeId);
  if (existing) {
    throw httpError(409, "Follow request already exists");
  }
  try {
    const row = await insertFollowRequest(db, {
      followId: crypto.randomUUID(),
      notificationId: crypto.randomUUID(),
      requesterId,
      addresseeId,
    });
    return c.json(toFollowJson(row), 201);
  } catch (error) {
    if (isDuplicateFollow(error)) {
      throw httpError(409, "Follow request already exists");
    }
    throw error;
  }
});

const acceptRoute = createRoute({
  method: "post",
  path: "/requests/{id}/accept",
  tags: ["follows"],
  summary: "Accept an incoming follow request",
  description: "Only the addressee can accept a pending request.",
  security,
  request: { params: IdParamsSchema },
  responses: {
    200: {
      description: "The accepted mutual follow.",
      content: { "application/json": { schema: FollowSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Request not found. The request is missing, not pending, or " +
        "not addressed to the caller.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

follows.openapi(acceptRoute, async (c) => {
  assertPermission(c, { follow: ["accept"] });
  const { id } = c.req.valid("param");
  const row = await acceptFollowRequest(c.get("db"), {
    id,
    addresseeId: c.get("userId"),
    acceptedAt: new Date(),
  });
  if (!row) {
    throw notFound();
  }
  return c.json(toFollowJson(row), 200);
});

const declineRoute = createRoute({
  method: "post",
  path: "/requests/{id}/decline",
  tags: ["follows"],
  summary: "Decline an incoming follow request",
  description: "Only the addressee can decline a pending request.",
  security,
  request: { params: IdParamsSchema },
  responses: {
    204: { description: "The request was declined. The body is empty." },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Request not found. The request is missing, not pending, or " +
        "not addressed to the caller.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

follows.openapi(declineRoute, async (c) => {
  assertPermission(c, { follow: ["decline"] });
  const { id } = c.req.valid("param");
  const row = await declineFollowRequest(c.get("db"), {
    id,
    addresseeId: c.get("userId"),
  });
  if (!row) {
    throw notFound();
  }
  return c.body(null, 204);
});

const cancelRoute = createRoute({
  method: "delete",
  path: "/requests/{id}",
  tags: ["follows"],
  summary: "Cancel an outgoing pending follow request",
  description: "Only the requester can cancel a pending request.",
  security,
  request: { params: IdParamsSchema },
  responses: {
    204: { description: "The request was canceled. The body is empty." },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Request not found. The request is missing, not pending, or " +
        "not sent by the caller.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

follows.openapi(cancelRoute, async (c) => {
  assertPermission(c, { follow: ["cancel"] });
  const { id } = c.req.valid("param");
  const row = await cancelFollowRequest(c.get("db"), {
    id,
    requesterId: c.get("userId"),
  });
  if (!row) {
    throw notFound();
  }
  return c.body(null, 204);
});

const unfollowRoute = createRoute({
  method: "delete",
  path: "/{id}",
  tags: ["follows"],
  summary: "Unfollow an accepted mutual follow",
  description:
    "Either participant can unfollow an accepted follow. An admin can " +
    "delete any follow in any status.",
  security,
  request: { params: IdParamsSchema },
  responses: {
    204: { description: "The follow was deleted. The body is empty." },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Follow not found. The row is missing, not accepted, or does " +
        "not belong to the caller.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

follows.openapi(unfollowRoute, async (c) => {
  assertPermission(c, { follow: ["delete"] });
  const { id } = c.req.valid("param");
  const db = c.get("db");
  const row = c.get("isAdmin")
    ? await deleteAnyFollow(db, id)
    : await deleteAcceptedFollowForParticipant(db, {
        id,
        userId: c.get("userId"),
      });
  if (!row) {
    throw notFound();
  }
  return c.body(null, 204);
});

export default follows;
