/**
 * Version 1 of the tracks REST endpoints.
 *
 * This app is mounted at /api/v1/tracks by src/routes/v1/index.ts.
 * Every route requires a Better Auth session. A track of another user
 * is hidden with 404. A delete is a soft delete and detaches the
 * units. Each route is a zod-openapi route.
 */

import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import { findActiveUnit } from "../../db/unit/get-unit";
import {
  findActiveTrack,
  listActiveTracks,
  listTrackUnits,
  type TrackRow,
} from "../../db/track/get-track";
import { findFollowByPair } from "../../db/follow/get-follow";
import { findUser } from "../../db/user/find-user";
import { httpError } from "../../http-error";
import {
  insertTrack,
  linkTrackUnit,
  reorderTrackUnits,
  softDeleteTrack,
  unlinkTrackUnit,
  updateTrack,
} from "../../db/track/mutate-track";
import {
  findAssignmentByTrack,
  listTrackAssignments,
  type TrackAssignmentWithUser,
} from "../../db/track-assignment/get-track-assignment";
import {
  insertPendingTrackAssignment,
  softDeleteTrackAssignmentFromTrack,
} from "../../db/track-assignment/mutate-track-assignment";
import { assertPermission, ownerScope, type Env } from "./session";
import { ErrorSchema, IdParamsSchema } from "../../schemas/v1/worksheet";
import {
  AddTrackUnitInputSchema,
  ReorderTrackUnitsInputSchema,
  TrackListQuerySchema,
  TrackListSchema,
  TrackSchema,
  TrackUnitsListSchema,
  TrackUnitSchema,
  UnitIdParamsSchema,
  UpdateTrackInputSchema,
  CreateTrackInputSchema,
} from "../../schemas/v1/track";
import {
  AssignmentIdParamsSchema,
  AssignTrackUserInputSchema,
  TrackAssignmentTrackListQuerySchema,
  TrackAssignmentWithUserListSchema,
  TrackAssignmentWithUserSchema,
} from "../../schemas/v1/track-assignment";

const tracks = new OpenAPIHono<Env>();

// Both security schemes below are defined in src/routes/index.ts.
// A request must satisfy bearerAuth or cookieAuth.
const security: Array<Record<string, string[]>> = [
  { bearerAuth: [] },
  { cookieAuth: [] },
];

// Throw 404. Used when a track is missing, soft-deleted, or foreign.
const notFound = () => httpError(404, "Track not found");

// Convert one track row to JSON. Do not expose deleted_at. It is an
// internal column for the soft delete.
function toTrackJson(row: TrackRow) {
  return {
    id: row.id,
    title: row.title,
    userId: row.userId,
    isPrimary: row.isPrimary,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// Path parameters of the remove-unit endpoint.
const TrackUnitParamsSchema = IdParamsSchema.extend(UnitIdParamsSchema.shape);

// Path parameters of the track assignment delete endpoint.
const TrackAssignmentParamsSchema = IdParamsSchema.extend(
  AssignmentIdParamsSchema.shape,
);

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

// Convert one owner assignment row to JSON. Do not expose deleted_at.
function toTrackAssignmentWithUserJson(row: TrackAssignmentWithUser) {
  return {
    id: row.id,
    userId: row.userId,
    userName: row.userName,
    userEmail: row.userEmail,
    trackId: row.trackId,
    trackTitle: row.trackTitle,
    isActive: row.isActive,
    status: row.acceptedAt ? ("accepted" as const) : ("pending" as const),
    acceptedAt: row.acceptedAt ? row.acceptedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const listRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["tracks"],
  summary: "List the tracks of the authenticated user",
  security,
  request: { query: TrackListQuerySchema },
  responses: {
    200: {
      description: "One page of active tracks.",
      content: { "application/json": { schema: TrackListSchema } },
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

tracks.openapi(listRoute, async (c) => {
  const { page, limit, order, userId } = c.req.valid("query");
  const db = c.get("db");
  const { rows, total } = await listActiveTracks(db, ownerScope(c), {
    page,
    limit,
    order,
    userId,
  });
  return c.json(
    {
      tracks: rows.map((row) => ({
        ...toTrackJson(row),
        unitCount: row.unitCount,
        ownerName: row.ownerName,
        ownerEmail: row.ownerEmail,
      })),
      page,
      limit,
      total,
    },
    200,
  );
});

const createTrackRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["tracks"],
  summary: "Create a track",
  description:
    "Requires the teacher or admin role. The authenticated user " +
    "becomes the owner.",
  security,
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: CreateTrackInputSchema } },
    },
  },
  responses: {
    201: {
      description: "The track was created.",
      content: { "application/json": { schema: TrackSchema } },
    },
    400: {
      description:
        "The title is missing, empty, or longer than 200 characters.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

tracks.openapi(createTrackRoute, async (c) => {
  assertPermission(c, { track: ["create"] });
  const { title } = c.req.valid("json");
  const db = c.get("db");
  const row = await insertTrack(db, {
    id: crypto.randomUUID(),
    title,
    userId: c.get("userId"),
  });
  return c.json(toTrackJson(row), 201);
});

const getRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["tracks"],
  summary: "Return one track",
  security,
  request: { params: IdParamsSchema },
  responses: {
    200: {
      description: "The track.",
      content: { "application/json": { schema: TrackSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Track not found. The id is unknown, soft-deleted, or owned by another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

tracks.openapi(getRoute, async (c) => {
  const { id } = c.req.valid("param");
  const db = c.get("db");
  const row = await findActiveTrack(db, id, ownerScope(c));
  if (!row) {
    throw notFound();
  }
  return c.json(toTrackJson(row), 200);
});

const patchRoute = createRoute({
  method: "patch",
  path: "/{id}",
  tags: ["tracks"],
  summary: "Update one track",
  description:
    "Requires the teacher or admin role on an owned track. " +
    "Updates the title, the primary flag, or both. Setting " +
    "isPrimary to true unsets the previous primary track of the user " +
    "in the same write.",
  security,
  request: {
    params: IdParamsSchema,
    body: {
      required: true,
      content: { "application/json": { schema: UpdateTrackInputSchema } },
    },
  },
  responses: {
    200: {
      description: "The track after the update.",
      content: { "application/json": { schema: TrackSchema } },
    },
    400: {
      description:
        "The body has no field, or the title is empty or longer " +
        "than 200 characters.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Track not found. The id is unknown, soft-deleted, or owned by another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

tracks.openapi(patchRoute, async (c) => {
  assertPermission(c, { track: ["update"] });
  const { id } = c.req.valid("param");
  const { title, isPrimary } = c.req.valid("json");
  const db = c.get("db");
  // Load the row first. The unset of the previous primary track must
  // not run when the target row does not exist.
  const track = await findActiveTrack(db, id, ownerScope(c));
  if (!track) {
    throw notFound();
  }
  const row = await updateTrack(db, {
    id,
    userId: track.userId,
    title,
    isPrimary,
  });
  if (!row) {
    throw notFound();
  }
  return c.json(toTrackJson(row), 200);
});

const deleteRoute = createRoute({
  method: "delete",
  path: "/{id}",
  tags: ["tracks"],
  summary: "Soft delete one track",
  description:
    "Requires the teacher or admin role on an owned track. " +
    "Sets deleted_at and detaches the units of the track. The " +
    "units keep living without a track link.",
  security,
  request: { params: IdParamsSchema },
  responses: {
    204: { description: "The track was deleted. The body is empty." },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Track not found. The id is unknown, soft-deleted, or owned by another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

tracks.openapi(deleteRoute, async (c) => {
  assertPermission(c, { track: ["delete"] });
  const { id } = c.req.valid("param");
  const db = c.get("db");
  // Load the row first. The detach of the units must not run when
  // the target row is missing, soft-deleted, or out of scope.
  const track = await findActiveTrack(db, id, ownerScope(c));
  if (!track) {
    throw notFound();
  }
  const row = await softDeleteTrack(db, { id, userId: track.userId });
  if (!row) {
    throw notFound();
  }
  return c.body(null, 204);
});

const listUnitsRoute = createRoute({
  method: "get",
  path: "/{id}/units",
  tags: ["tracks"],
  summary: "List the units of one track",
  description: "The units are ordered by their position in the track.",
  security,
  request: { params: IdParamsSchema },
  responses: {
    200: {
      description: "The units of the track, ordered by position.",
      content: { "application/json": { schema: TrackUnitsListSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Track not found. The id is unknown, soft-deleted, or owned by another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

tracks.openapi(listUnitsRoute, async (c) => {
  const { id } = c.req.valid("param");
  const db = c.get("db");
  const track = await findActiveTrack(db, id, ownerScope(c));
  if (!track) {
    throw notFound();
  }
  const units = await listTrackUnits(db, id);
  return c.json({ units }, 200);
});

const addUnitRoute = createRoute({
  method: "post",
  path: "/{id}/units",
  tags: ["tracks"],
  summary: "Add one unit to the track",
  description:
    "Requires the teacher or admin role on an owned track. " +
    "The unit must be active and belong to the same user. The new " +
    "unit goes to the end of the track.",
  security,
  request: {
    params: IdParamsSchema,
    body: {
      required: true,
      content: { "application/json": { schema: AddTrackUnitInputSchema } },
    },
  },
  responses: {
    201: {
      description: "The unit was added. The row shows its position.",
      content: { "application/json": { schema: TrackUnitSchema } },
    },
    400: {
      description: "The unitId is missing.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "The track or the unit is unknown, soft-deleted, or owned by " +
        "another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    409: {
      description: "The unit is already linked to a track.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

tracks.openapi(addUnitRoute, async (c) => {
  assertPermission(c, { track: ["update"] });
  const { id } = c.req.valid("param");
  const { unitId } = c.req.valid("json");
  const db = c.get("db");
  const track = await findActiveTrack(db, id, ownerScope(c));
  if (!track) {
    throw notFound();
  }
  const unit = await findActiveUnit(db, unitId, {
    userId: track.userId,
    allOwners: false,
  });
  if (!unit) {
    throw httpError(404, "Unit not found");
  }
  if (unit.trackId !== null) {
    throw httpError(409, "Unit already linked to a track");
  }
  const row = await linkTrackUnit(db, { trackId: id, unitId });
  // A concurrent request linked the unit first.
  if (!row) {
    throw httpError(409, "Unit already linked to a track");
  }
  return c.json(row, 201);
});

const reorderUnitsRoute = createRoute({
  method: "patch",
  path: "/{id}/units",
  tags: ["tracks"],
  summary: "Reorder the units of the track",
  description:
    "Requires the teacher or admin role on an owned track. " +
    "The body holds every unit of the track, in the new order, with " +
    "at most 20 unit ids and no duplicate id. The positions run " +
    "from 1 to n, in the array order.",
  security,
  request: {
    params: IdParamsSchema,
    body: {
      required: true,
      content: { "application/json": { schema: ReorderTrackUnitsInputSchema } },
    },
  },
  responses: {
    200: {
      description: "The units of the track, in the new order.",
      content: { "application/json": { schema: TrackUnitsListSchema } },
    },
    400: {
      description:
        "The unitIds field is missing, longer than 20 ids, or holds " +
        "a duplicate id.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Track not found. The id is unknown, soft-deleted, or owned by another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

tracks.openapi(reorderUnitsRoute, async (c) => {
  assertPermission(c, { track: ["update"] });
  const { id } = c.req.valid("param");
  const { unitIds } = c.req.valid("json");
  const db = c.get("db");
  const track = await findActiveTrack(db, id, ownerScope(c));
  if (!track) {
    throw notFound();
  }
  // The positions run from 1 to n, so every id must appear once. The
  // schema caps the array at 20 ids.
  if (new Set(unitIds).size !== unitIds.length) {
    throw httpError(400, "The unitIds array holds a duplicate id");
  }
  await reorderTrackUnits(db, { trackId: id, unitIds });
  const units = await listTrackUnits(db, id);
  return c.json({ units }, 200);
});

const removeUnitRoute = createRoute({
  method: "delete",
  path: "/{id}/units/{unitId}",
  tags: ["tracks"],
  summary: "Remove one unit from the track",
  description:
    "Requires the teacher or admin role on an owned track. " +
    "The unit keeps living without a track link.",
  security,
  request: { params: TrackUnitParamsSchema },
  responses: {
    204: { description: "The unit was removed. The body is empty." },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "The track is unknown, soft-deleted, or foreign, or the unit " +
        "is not in the track.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

tracks.openapi(removeUnitRoute, async (c) => {
  assertPermission(c, { track: ["update"] });
  const { id, unitId } = c.req.valid("param");
  const db = c.get("db");
  const track = await findActiveTrack(db, id, ownerScope(c));
  if (!track) {
    throw notFound();
  }
  const row = await unlinkTrackUnit(db, { trackId: id, unitId });
  if (!row) {
    throw httpError(404, "Unit not found");
  }
  return c.body(null, 204);
});

const listAssignmentsRoute = createRoute({
  method: "get",
  path: "/{id}/assignments",
  tags: ["tracks"],
  summary: "List the assignments of one track",
  description:
    "Requires the teacher or admin role on an owned track. " +
    "Returns every non-deleted assignment row of the track.",
  security,
  request: {
    params: IdParamsSchema,
    query: TrackAssignmentTrackListQuerySchema,
  },
  responses: {
    200: {
      description: "One page of track assignments with user fields.",
      content: {
        "application/json": {
          schema: TrackAssignmentWithUserListSchema,
        },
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
    404: {
      description:
        "Track not found. The id is unknown, soft-deleted, or owned by another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

tracks.openapi(listAssignmentsRoute, async (c) => {
  assertPermission(c, { track: ["read"] });
  const { id } = c.req.valid("param");
  const { page, limit, order } = c.req.valid("query");
  const db = c.get("db");
  const track = await findActiveTrack(db, id, ownerScope(c));
  if (!track) {
    throw notFound();
  }
  const { rows, total } = await listTrackAssignments(db, id, {
    page,
    limit,
    order,
  });
  return c.json(
    {
      assignments: rows.map(toTrackAssignmentWithUserJson),
      page,
      limit,
      total,
    },
    200,
  );
});

const assignUserRoute = createRoute({
  method: "post",
  path: "/{id}/assignments",
  tags: ["tracks"],
  summary: "Assign a user to the track",
  description:
    "Requires the teacher or admin role on an owned track. " +
    "The track must be active and owned by the caller. The target " +
    "user must exist. A teacher caller needs an accepted mutual follow " +
    "with the target. The new share is pending and notifies the target " +
    "user. The target accepts before it becomes the current track and " +
    "clears the previous current flag.",
  security,
  request: {
    params: IdParamsSchema,
    body: {
      required: true,
      content: {
        "application/json": { schema: AssignTrackUserInputSchema },
      },
    },
  },
  responses: {
    201: {
      description: "The assignment was created.",
      content: { "application/json": { schema: TrackAssignmentWithUserSchema } },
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
        "The track was not found or is foreign, the target user was " +
        "not found, or no accepted mutual follow exists.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    409: {
      description: "The target user already has an assignment of the track.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

tracks.openapi(assignUserRoute, async (c) => {
  assertPermission(c, { track: ["update"] });
  const { id } = c.req.valid("param");
  const { userId } = c.req.valid("json");
  const db = c.get("db");
  const track = await findActiveTrack(db, id, ownerScope(c));
  if (!track) {
    throw notFound();
  }
  const targetUser = await findUser(db, userId);
  if (!targetUser) {
    throw httpError(404, "User not found");
  }
  if (!c.get("isAdmin")) {
    const mutualFollow = await findFollowByPair(db, c.get("userId"), userId);
    if (!mutualFollow?.acceptedAt) {
      throw httpError(404, "Mutual follow not found");
    }
  }
  const existing = await findAssignmentByTrack(db, userId, id);
  if (existing) {
    throw httpError(409, "Track assignment already exists");
  }
  try {
    const row = await insertPendingTrackAssignment(db, {
      id: crypto.randomUUID(),
      notificationId: crypto.randomUUID(),
      userId,
      trackId: id,
      actorId: c.get("userId"),
    });
    return c.json(
      toTrackAssignmentWithUserJson({
        ...row,
        trackTitle: track.title,
        userName: targetUser.name,
        userEmail: targetUser.email,
      }),
      201,
    );
  } catch (error) {
    if (isDuplicateAssignment(error)) {
      throw httpError(409, "Track assignment already exists");
    }
    throw error;
  }
});

const unassignUserRoute = createRoute({
  method: "delete",
  path: "/{id}/assignments/{assignmentId}",
  tags: ["tracks"],
  summary: "Un-assign a user from the track",
  description:
    "Requires the teacher or admin role on an owned track. Marks the " +
    "track_share_request notification read and creates no result " +
    "notification.",
  security,
  request: { params: TrackAssignmentParamsSchema },
  responses: {
    204: { description: "The assignment was deleted. The body is empty." },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "The track is unknown, soft-deleted, or foreign, or the " +
        "assignment is not in the track.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

tracks.openapi(unassignUserRoute, async (c) => {
  assertPermission(c, { track: ["update"] });
  const { id, assignmentId } = c.req.valid("param");
  const db = c.get("db");
  const track = await findActiveTrack(db, id, ownerScope(c));
  if (!track) {
    throw notFound();
  }
  const row = await softDeleteTrackAssignmentFromTrack(db, {
    id: assignmentId,
    trackId: id,
  });
  if (!row) {
    throw httpError(404, "Track assignment not found");
  }
  return c.body(null, 204);
});

export default tracks;
