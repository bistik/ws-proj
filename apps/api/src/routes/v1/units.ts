/**
 * Version 1 of the units REST endpoints.
 *
 * This app is mounted at /api/v1/units by src/routes/v1/index.ts.
 * The OpenAPI document shows the full path, with the mount prefixes.
 *
 * Every route requires a Better Auth session. Send the session cookie or
 * an Authorization bearer token. A unit of another user is hidden with
 * 404. A delete is a soft delete. The session middleware of
 * src/routes/v1/session.ts authenticates the request before a handler
 * runs.
 *
 * Each route is a zod-openapi route. The zod schemas validate the input
 * and generate the OpenAPI document served at /api/openapi.json.
 */

import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import {
  findActiveUnit,
  findActiveUnitWithTrack,
  listActiveUnits,
  type UnitRow,
} from "../../db/unit/get-unit";
import { httpError } from "../../http-error";
import {
  insertUnit,
  softDeleteUnit,
  updateUnit,
} from "../../db/unit/mutate-unit";
import { assertPermission, ownerScope, type Env } from "./session";
import { ErrorSchema, IdParamsSchema } from "../../schemas/v1/worksheet";
import {
  UnitListQuerySchema,
  UnitListSchema,
  UnitSchema,
  UnitTitleInputSchema,
  UnitWithTrackSchema,
  UpdateUnitInputSchema,
} from "../../schemas/v1/unit";
import { findActiveTrack } from "../../db/track/get-track";

const units = new OpenAPIHono<Env>();

// Both security schemes below are defined in src/routes/index.ts. One
// entry in the array means one allowed scheme. A request must satisfy
// bearerAuth or cookieAuth.
const security: Array<Record<string, string[]>> = [
  { bearerAuth: [] },
  { cookieAuth: [] },
];

// Throw 404. Used when a unit is missing, soft-deleted, or foreign.
// The error body is JSON, like every error of this API.
const notFound = () => httpError(404, "Unit not found");

// Convert one unit row to JSON. Do not expose deleted_at. It is an
// internal column for the soft delete.
function toUnitJson(row: UnitRow) {
  return {
    id: row.id,
    title: row.title,
    userId: row.userId,
    trackId: row.trackId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const listRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["units"],
  summary: "List the units of the authenticated user",
  security,
  request: { query: UnitListQuerySchema },
  responses: {
    200: {
      description: "One page of active units.",
      content: { "application/json": { schema: UnitListSchema } },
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

units.openapi(listRoute, async (c) => {
  const { page, limit, order, userId } = c.req.valid("query");
  const db = c.get("db");
  const { rows, total } = await listActiveUnits(db, ownerScope(c), {
    page,
    limit,
    order,
    userId,
  });
  return c.json(
    {
      units: rows.map((row) => ({
        ...toUnitJson(row),
        worksheetCount: row.worksheetCount,
        ownerName: row.ownerName,
        ownerEmail: row.ownerEmail,
        trackTitle: row.trackTitle,
      })),
      page,
      limit,
      total,
    },
    200,
  );
});

const createUnitRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["units"],
  summary: "Create a unit",
  description:
    "Requires the teacher or admin role. The authenticated user " +
    "becomes the owner.",
  security,
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: UnitTitleInputSchema } },
    },
  },
  responses: {
    201: {
      description: "The unit was created.",
      content: { "application/json": { schema: UnitSchema } },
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

units.openapi(createUnitRoute, async (c) => {
  assertPermission(c, { unit: ["create"] });
  const { title } = c.req.valid("json");
  const db = c.get("db");
  const row = await insertUnit(db, {
    id: crypto.randomUUID(),
    title,
    userId: c.get("userId"),
  });
  return c.json(toUnitJson(row), 201);
});

const getRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["units"],
  summary: "Return one unit",
  security,
  request: { params: IdParamsSchema },
  responses: {
    200: {
      description: "The unit with the title of its active track.",
      content: { "application/json": { schema: UnitWithTrackSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Unit not found. The id is unknown, soft-deleted, or owned by another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

units.openapi(getRoute, async (c) => {
  const { id } = c.req.valid("param");
  const db = c.get("db");
  const row = await findActiveUnitWithTrack(db, id, ownerScope(c));
  if (!row) {
    throw notFound();
  }
  return c.json({ ...toUnitJson(row), trackTitle: row.trackTitle }, 200);
});

const patchRoute = createRoute({
  method: "patch",
  path: "/{id}",
  tags: ["units"],
  summary: "Update one unit",
  description:
    "Requires the teacher or admin role on an owned unit. " +
    "Accepts an optional title and an optional trackId. At least one " +
    "field must be present. A null trackId removes the assignment. A " +
    "set trackId must name an active track of the same user.",
  security,
  request: {
    params: IdParamsSchema,
    body: {
      required: true,
      content: { "application/json": { schema: UpdateUnitInputSchema } },
    },
  },
  responses: {
    200: {
      description: "The unit after the update.",
      content: { "application/json": { schema: UnitSchema } },
    },
    400: {
      description:
        "The title is empty or longer than 200 characters, the body " +
        "is empty, or the track is unknown, soft-deleted, or owned by " +
        "another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Unit not found. The id is unknown, soft-deleted, or owned by another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

units.openapi(patchRoute, async (c) => {
  assertPermission(c, { unit: ["update"] });
  const { id } = c.req.valid("param");
  const { title, trackId } = c.req.valid("json");
  const db = c.get("db");
  // Check the unit first, so a missing or out-of-scope unit stays a 404
  // even when the track id is invalid.
  const existing = await findActiveUnit(db, id, ownerScope(c));
  if (!existing) {
    throw notFound();
  }
  if (trackId != null) {
    const track = await findActiveTrack(db, trackId, {
      userId: existing.userId,
      allOwners: false,
    });
    if (!track) {
      throw httpError(400, "Track not found");
    }
  }
  const row = await updateUnit(db, {
    id,
    userId: existing.userId,
    title,
    trackId,
  });
  if (!row) {
    throw notFound();
  }
  return c.json(toUnitJson(row), 200);
});

const deleteRoute = createRoute({
  method: "delete",
  path: "/{id}",
  tags: ["units"],
  summary: "Soft delete one unit",
  description:
    "Requires the teacher or admin role on an owned unit. " +
    "Sets deleted_at and detaches the active worksheets of the unit. " +
    "The worksheets keep living without a unit link.",
  security,
  request: { params: IdParamsSchema },
  responses: {
    204: { description: "The unit was deleted. The body is empty." },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Unit not found. The id is unknown, soft-deleted, or owned by another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

units.openapi(deleteRoute, async (c) => {
  assertPermission(c, { unit: ["delete"] });
  const { id } = c.req.valid("param");
  const db = c.get("db");
  // Load the row first. The detach of the worksheets must not run
  // when the target row is missing, soft-deleted, or out of scope.
  const unit = await findActiveUnit(db, id, ownerScope(c));
  if (!unit) {
    throw notFound();
  }
  const row = await softDeleteUnit(db, { id, userId: unit.userId });
  if (!row) {
    throw notFound();
  }
  return c.body(null, 204);
});

export default units;
