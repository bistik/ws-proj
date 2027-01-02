/**
 * Version 1 of the track assignment REST endpoints.
 *
 * This app is mounted at /api/v1/tracks/assignments before the tracks
 * router, so the static assignments segment is not read as a track id.
 * Every route requires a Better Auth session. An assignment of another
 * user is hidden with 404.
 */

import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import { findActiveTrack, findTrackOwnerId } from "../../db/track/get-track";
import {
  findActiveAssignment,
  findAssignmentByTrack,
  findLatestTrackOutline,
  listActiveAssignments,
  listOutgoingPendingAssignments,
  type OutgoingTrackShare,
  type TrackAssignmentRow,
  type TrackAssignmentWithTitle,
} from "../../db/track-assignment/get-track-assignment";
import {
  acceptTrackAssignment,
  declineTrackAssignment,
  insertTrackAssignment,
  softDeleteTrackAssignment,
  updateTrackAssignment,
} from "../../db/track-assignment/mutate-track-assignment";
import { httpError } from "../../http-error";
import { assertPermission, ownerScope, type Env } from "./session";
import { ErrorSchema, IdParamsSchema } from "../../schemas/v1/worksheet";
import {
  CreateTrackAssignmentInputSchema,
  OutgoingTrackShareListSchema,
  TrackAssignmentListQuerySchema,
  TrackAssignmentListSchema,
  TrackAssignmentTrackListQuerySchema,
  TrackAssignmentSchema,
  TrackOutlineSchema,
  UpdateTrackAssignmentInputSchema,
} from "../../schemas/v1/track-assignment";

const assignments = new OpenAPIHono<Env>();

// Both security schemes below are defined in src/routes/index.ts.
// A request must satisfy bearerAuth or cookieAuth.
const security: Array<Record<string, string[]>> = [
  { bearerAuth: [] },
  { cookieAuth: [] },
];

// Throw 404. Used when an assignment is missing, soft-deleted, or
// foreign.
const notFound = () => httpError(404, "Track assignment not found");

// Detect a duplicate assignment from the unique index. D1 wraps the
// error, so the check follows the cause chain.
function isDuplicateAssignment(error: unknown): boolean {
  let current: unknown = error;
  while (current instanceof Error) {
    if (
      current.message.includes("UNIQUE constraint failed") &&
      current.message.includes("track_assignment.user_id") &&
      current.message.includes("track_assignment.track_id")
    ) {
      return true;
    }
    current = current.cause;
  }
  return false;
}

// Convert one assignment row to JSON. Do not expose deleted_at.
function toAssignmentJson(row: TrackAssignmentWithTitle) {
  return {
    id: row.id,
    userId: row.userId,
    trackId: row.trackId,
    isActive: row.isActive,
    status: row.acceptedAt ? ("accepted" as const) : ("pending" as const),
    acceptedAt: row.acceptedAt ? row.acceptedAt.toISOString() : null,
    trackTitle: row.trackTitle,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const listRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["tracks"],
  summary: "List the track assignments of the authenticated user",
  security,
  request: { query: TrackAssignmentListQuerySchema },
  responses: {
    200: {
      description: "One page of track assignments.",
      content: { "application/json": { schema: TrackAssignmentListSchema } },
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

assignments.openapi(listRoute, async (c) => {
  const { page, limit, order, isActive } = c.req.valid("query");
  const db = c.get("db");
  const { rows, total } = await listActiveAssignments(db, ownerScope(c), {
    page,
    limit,
    order,
    isActive: isActive === undefined ? undefined : isActive === "true",
  });
  return c.json(
    {
      assignments: rows.map(toAssignmentJson),
      page,
      limit,
      total,
    },
    200,
  );
});

// Convert one outgoing pending share row to JSON. Do not expose deleted_at.
function toOutgoingShareJson(row: OutgoingTrackShare) {
  return {
    id: row.id,
    trackId: row.trackId,
    trackTitle: row.trackTitle,
    userId: row.userId,
    userName: row.userName,
    status: "pending" as const,
    createdAt: row.createdAt.toISOString(),
  };
}

const outgoingRoute = createRoute({
  method: "get",
  path: "/outgoing",
  tags: ["tracks"],
  summary: "List the outgoing pending shares of the authenticated teacher",
  description:
    "Requires the teacher or admin role. Returns pending non-deleted " +
    "assignments on active non-deleted tracks owned by the caller.",
  security,
  request: { query: TrackAssignmentTrackListQuerySchema },
  responses: {
    200: {
      description: "One page of outgoing pending shares.",
      content: {
        "application/json": { schema: OutgoingTrackShareListSchema },
      },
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
      description: "The role is not teacher or admin.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

assignments.openapi(outgoingRoute, async (c) => {
  assertPermission(c, { track: ["read"] });
  const { page, limit, order } = c.req.valid("query");
  const db = c.get("db");
  const { rows, total } = await listOutgoingPendingAssignments(
    db,
    c.get("userId"),
    { page, limit, order },
  );
  return c.json(
    {
      assignments: rows.map(toOutgoingShareJson),
      page,
      limit,
      total,
    },
    200,
  );
});

const createAssignmentRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["tracks"],
  summary: "Assign a track to the authenticated user",
  description:
    "The track must be active and belong to the same user. The new " +
    "assignment is accepted and becomes the current track of the user. " +
    "It clears the previous current flag.",
  security,
  request: {
    body: {
      required: true,
      content: {
        "application/json": { schema: CreateTrackAssignmentInputSchema },
      },
    },
  },
  responses: {
    201: {
      description: "The assignment was created.",
      content: { "application/json": { schema: TrackAssignmentSchema } },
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
        "Track not found. The track is unknown, soft-deleted, or owned " +
        "by another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    409: {
      description: "The user already has an assignment of the track.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

assignments.openapi(createAssignmentRoute, async (c) => {
  const { trackId } = c.req.valid("json");
  const db = c.get("db");
  const userId = c.get("userId");
  const track = await findActiveTrack(db, trackId, ownerScope(c));
  if (!track) {
    throw httpError(404, "Track not found");
  }
  const existing = await findAssignmentByTrack(db, userId, trackId);
  if (existing) {
    throw httpError(409, "Track assignment already exists");
  }
  let row: TrackAssignmentRow;
  try {
    row = await insertTrackAssignment(db, {
      id: crypto.randomUUID(),
      userId,
      trackId,
    });
  } catch (error) {
    if (isDuplicateAssignment(error)) {
      throw httpError(409, "Track assignment already exists");
    }
    throw error;
  }
  return c.json(
    toAssignmentJson({ ...row, trackTitle: track.title }),
    201,
  );
});

const latestRoute = createRoute({
  method: "get",
  path: "/latest",
  tags: ["tracks"],
  summary: "Return the latest track assignment outline",
  description:
    "The current accepted non-deleted assignment of the authenticated " +
    "user, or the newest accepted one when no row is current. Pending " +
    "and declined shares are ignored. Includes ordered units and newest " +
    "worksheets.",
  security,
  responses: {
    200: {
      description: "The latest track outline.",
      content: { "application/json": { schema: TrackOutlineSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Track assignment not found. The user has no valid assignment.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

assignments.openapi(latestRoute, async (c) => {
  const db = c.get("db");
  const outline = await findLatestTrackOutline(db, c.get("userId"));
  if (!outline) {
    throw notFound();
  }
  return c.json(outline, 200);
});

const getRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["tracks"],
  summary: "Return one track assignment",
  security,
  request: { params: IdParamsSchema },
  responses: {
    200: {
      description: "The track assignment.",
      content: { "application/json": { schema: TrackAssignmentSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Assignment not found. The id is unknown, soft-deleted, or " +
        "owned by another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

assignments.openapi(getRoute, async (c) => {
  const { id } = c.req.valid("param");
  const db = c.get("db");
  const row = await findActiveAssignment(db, id, ownerScope(c));
  if (!row) {
    throw notFound();
  }
  return c.json(toAssignmentJson(row), 200);
});

const patchRoute = createRoute({
  method: "patch",
  path: "/{id}",
  tags: ["tracks"],
  summary: "Update one track assignment",
  description:
    "Setting isActive to true selects this accepted row as the current " +
    "track of the user and clears the previous current row. A pending " +
    "share is rejected. False clears the current flag. A status of " +
    "accepted accepts a pending share as current and creates one " +
    "track_share_request_accepted notification for the track owner. A " +
    "status of declined soft-deletes a pending share, returns 204, and " +
    "creates one track_share_request_declined notification for the " +
    "track owner. Both mark the track_share_request notification read.",
  security,
  request: {
    params: IdParamsSchema,
    body: {
      required: true,
      content: {
        "application/json": { schema: UpdateTrackAssignmentInputSchema },
      },
    },
  },
  responses: {
    200: {
      description: "The assignment after the update.",
      content: { "application/json": { schema: TrackAssignmentSchema } },
    },
    204: { description: "The pending assignment was declined." },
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
        "Assignment not found. The id is unknown, soft-deleted, " +
        "already accepted for a status update, or owned by another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

assignments.openapi(patchRoute, async (c) => {
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");
  const db = c.get("db");

  if (body.status !== undefined) {
    const userId = c.get("userId");
    const current = await findActiveAssignment(db, id, {
      userId,
      allOwners: false,
    });
    if (!current || current.acceptedAt) {
      throw notFound();
    }
    const trackOwnerId = await findTrackOwnerId(db, current.trackId);
    if (!trackOwnerId) {
      throw notFound();
    }
    if (body.status === "declined") {
      const row = await declineTrackAssignment(db, {
        id,
        userId,
        trackOwnerId,
        notificationId: crypto.randomUUID(),
      });
      if (!row) {
        throw notFound();
      }
      return c.body(null, 204);
    }
    const row = await acceptTrackAssignment(db, {
      id,
      userId,
      trackOwnerId,
      notificationId: crypto.randomUUID(),
      acceptedAt: new Date(),
    });
    if (!row) {
      throw notFound();
    }
    return c.json(
      toAssignmentJson({ ...row, trackTitle: current.trackTitle }),
      200,
    );
  }

  const isActive = body.isActive;
  if (isActive === undefined) {
    throw httpError(400, "The body values are invalid");
  }
  // Load the row first. The unset of the previous current row must not
  // run when the target row does not exist.
  const current = await findActiveAssignment(db, id, ownerScope(c));
  if (!current) {
    throw notFound();
  }
  const row = await updateTrackAssignment(db, {
    id,
    userId: current.userId,
    isActive,
  });
  if (!row) {
    throw notFound();
  }
  return c.json(
    toAssignmentJson({ ...row, trackTitle: current.trackTitle }),
    200,
  );
});

const deleteRoute = createRoute({
  method: "delete",
  path: "/{id}",
  tags: ["tracks"],
  summary: "Soft delete one track assignment",
  security,
  request: { params: IdParamsSchema },
  responses: {
    204: { description: "The assignment was deleted. The body is empty." },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Assignment not found. The id is unknown, soft-deleted, or " +
        "owned by another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

assignments.openapi(deleteRoute, async (c) => {
  const { id } = c.req.valid("param");
  const db = c.get("db");
  const current = await findActiveAssignment(db, id, ownerScope(c));
  if (!current) {
    throw notFound();
  }
  const row = await softDeleteTrackAssignment(db, {
    id,
    userId: current.userId,
  });
  if (!row) {
    throw notFound();
  }
  return c.body(null, 204);
});

export default assignments;
