/**
 * Version 1 of the follows REST endpoints.
 *
 * A follow starts as a pending request. Accepting it makes the follow
 * mutual. Declining, canceling, or unfollowing deletes the row.
 */

import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import {
  acceptFollowRequest,
  deleteAnyFollow,
  deleteFollowForParticipant,
  insertFollowRequest,
} from "../../db/follow/mutate-follow";
import {
  findFollowByPair,
  listFollows,
  type FollowRow,
  type FollowWithUsersRow,
} from "../../db/follow/get-follow";
import { findUser } from "../../db/user/find-user";
import { httpError } from "../../http-error";
import { assertPermission, type Env } from "./session";
import { ErrorSchema, IdParamsSchema } from "../../schemas/v1/worksheet";
import {
  CreateFollowRequestInputSchema,
  FollowListQuerySchema,
  FollowListSchema,
  FollowSchema,
  UpdateFollowInputSchema,
} from "../../schemas/v1/follow";

const follows = new OpenAPIHono<Env>();

// Both security schemes below are defined in src/routes/index.ts.
// A request must satisfy bearerAuth or cookieAuth.
const security: Array<Record<string, string[]>> = [
  { bearerAuth: [] },
  { cookieAuth: [] },
];

// Throw 404 for a missing or hidden follow resource.
const notFound = () => httpError(404, "Follow not found");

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

// Convert one follow row with both user summaries to JSON.
function toFollowWithUsersJson(row: FollowWithUsersRow) {
  return {
    ...toFollowJson(row),
    requester: row.requester,
    addressee: row.addressee,
    activeTrackId: row.activeTrackId,
    activeTrackTitle: row.activeTrackTitle,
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

const listRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["follows"],
  summary: "List follows",
  description:
    "The view query selects incoming pending requests, outgoing " +
    "pending requests, accepted mutual follows, or all follows. The " +
    "accepted view includes the peer's current track fields. The all " +
    "view requires the admin role.",
  security,
  request: { query: FollowListQuerySchema },
  responses: {
    200: {
      description: "One page of follows with both user summaries.",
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
      description: "The all view requires an admin user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

follows.openapi(listRoute, async (c) => {
  const { view, page, limit, order } = c.req.valid("query");
  if (view === "all") {
    assertPermission(c, { follow: ["list"] });
  } else {
    assertPermission(c, { follow: ["read"] });
  }
  const { rows, total } = await listFollows(c.get("db"), {
    view,
    userId: c.get("userId"),
    page,
    limit,
    order,
  });
  return c.json(
    {
      follows: rows.map(toFollowWithUsersJson),
      page,
      limit,
      total,
    },
    200,
  );
});

const createFollowRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["follows"],
  summary: "Send a follow request",
  description:
    "Creates one pending follow and one follow_request notification " +
    "for the addressee. A self-follow is rejected with 400. A repeat " +
    "active follow in either direction is rejected with 409.",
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
      description: "The pending follow.",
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

follows.openapi(createFollowRoute, async (c) => {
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

const updateRoute = createRoute({
  method: "patch",
  path: "/{id}",
  tags: ["follows"],
  summary: "Accept a pending follow request",
  description:
    "Only the addressee can accept a pending follow. The server sets " +
    "acceptedAt, marks the follow_request notification read, and " +
    "creates one follow_request_accepted notification for the requester.",
  security,
  request: {
    params: IdParamsSchema,
    body: {
      required: true,
      content: {
        "application/json": { schema: UpdateFollowInputSchema },
      },
    },
  },
  responses: {
    200: {
      description: "The accepted mutual follow.",
      content: { "application/json": { schema: FollowSchema } },
    },
    400: {
      description: "The body values are invalid.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Follow not found. The follow is missing, accepted, or not " +
        "addressed to the caller.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

follows.openapi(updateRoute, async (c) => {
  assertPermission(c, { follow: ["accept"] });
  const { id } = c.req.valid("param");
  c.req.valid("json");
  const row = await acceptFollowRequest(c.get("db"), {
    id,
    addresseeId: c.get("userId"),
    acceptedAt: new Date(),
    notificationId: crypto.randomUUID(),
  });
  if (!row) {
    throw notFound();
  }
  return c.json(toFollowJson(row), 200);
});

const deleteRoute = createRoute({
  method: "delete",
  path: "/{id}",
  tags: ["follows"],
  summary: "Delete a follow",
  description:
    "The requester cancels a pending follow, the addressee declines " +
    "it, and either participant unfollows an accepted follow. An " +
    "admin can delete any follow. A decline creates one " +
    "follow_request_declined notification for the requester. Cancel, " +
    "unfollow, and admin delete create no result notification. The " +
    "follow_request notification is marked read.",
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
        "Follow not found. The row is missing or does not belong to " +
        "the caller.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

follows.openapi(deleteRoute, async (c) => {
  assertPermission(c, { follow: ["delete"] });
  const { id } = c.req.valid("param");
  const db = c.get("db");
  const row = c.get("isAdmin")
    ? await deleteAnyFollow(db, id)
    : await deleteFollowForParticipant(db, {
        id,
        userId: c.get("userId"),
      });
  if (!row) {
    throw notFound();
  }
  return c.body(null, 204);
});

export default follows;
