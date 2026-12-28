/**
 * Version 1 of the worksheets REST endpoints.
 *
 * This app is mounted at /api/v1/worksheets by src/routes/v1/index.ts.
 * The OpenAPI document shows the full path, with the mount prefixes.
 *
 * Every route requires a Better Auth session. Send the session cookie or
 * an Authorization bearer token. A worksheet of another user is hidden
 * with 404. A delete is a soft delete. The session middleware of
 * src/routes/v1/session.ts authenticates the request before a handler
 * runs.
 *
 * Each route is a zod-openapi route. The zod schemas validate the input
 * and generate the OpenAPI document served at /api/openapi.json.
 */

import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import {
  findActiveWorksheet,
  listActiveUnitWorksheets,
  listActiveWorksheets,
  type WorksheetRow,
} from "../../db/worksheet/get-worksheet";
import { findActiveUnit } from "../../db/unit/get-unit";
import type { Db } from "../../db/db";
import { httpError } from "../../http-error";
import {
  copyWorksheet,
  insertWorksheet,
  isPositionConflict,
  softDeleteWorksheet,
  swapWorksheetPositions,
  updateWorksheet,
} from "../../db/worksheet/mutate-worksheet";
import { assertPermission, ownerScope, type Env } from "./session";
import {
  CreateWorksheetInputSchema,
  ErrorSchema,
  IdParamsSchema,
  ListQuerySchema,
  MoveWorksheetInputSchema,
  UpdateWorksheetInputSchema,
  WorksheetListSchema,
  WorksheetSchema,
} from "../../schemas/v1/worksheet";

const worksheets = new OpenAPIHono<Env>();

// Both security schemes below are defined in src/routes/index.ts. One
// entry in the array means one allowed scheme. A request must satisfy
// bearerAuth or cookieAuth.
const security: Array<Record<string, string[]>> = [
  { bearerAuth: [] },
  { cookieAuth: [] },
];

// Throw 404. Used when a worksheet is missing, soft-deleted, or foreign.
// The error body is JSON, like every error of this API.
const notFound = () => httpError(404, "Worksheet not found");

// Convert one worksheet row to JSON. Do not expose deleted_at. It is an
// internal column for the soft delete.
function toWorksheetJson(row: WorksheetRow) {
  return {
    id: row.id,
    title: row.title,
    userId: row.userId,
    unitId: row.unitId,
    position: row.position,
    isPublished: row.isPublished,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// Check that the unit id names an active unit of the given user. Throw
// 400 when it does not.
async function assertActiveUnit(db: Db, unitId: string, userId: string) {
  const unit = await findActiveUnit(db, unitId, {
    userId,
    allOwners: false,
  });
  if (!unit) {
    throw httpError(400, "Unit not found");
  }
}

const listRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["worksheets"],
  summary: "List the worksheets of the authenticated user",
  security,
  request: { query: ListQuerySchema },
  responses: {
    200: {
      description: "One page of active worksheets.",
      content: { "application/json": { schema: WorksheetListSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

worksheets.openapi(listRoute, async (c) => {
  const { page, limit, order, hasSubmissions, unitId } = c.req.valid("query");
  if (order === "position" && unitId === undefined) {
    throw httpError(400, "unitId is required when order is position");
  }
  const db = c.get("db");
  const { rows, total } = await listActiveWorksheets(db, ownerScope(c), {
    page,
    limit,
    order,
    hasSubmissions: hasSubmissions === undefined ? undefined : hasSubmissions === "true",
    unitId,
  });
  return c.json(
    {
      worksheets: rows.map((row) => ({
        ...toWorksheetJson(row),
        submissionCount: row.submissionCount,
        latestSubmissionAt:
          row.latestSubmissionAt === null
            ? null
            : new Date(row.latestSubmissionAt * 1000).toISOString(),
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

const createWorksheetRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["worksheets"],
  summary: "Create a worksheet",
  description:
    "Requires the teacher or admin role. The authenticated user " +
    "becomes the owner. An optional unitId " +
    "assigns the worksheet to an active unit of the same user. A unit " +
    "delete detaches its active worksheets, so their unitId becomes " +
    "null.",
  security,
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: CreateWorksheetInputSchema } },
    },
  },
  responses: {
    201: {
      description: "The worksheet was created.",
      content: { "application/json": { schema: WorksheetSchema } },
    },
    400: {
      description:
        "The title is missing, empty, or longer than 255 characters, " +
        "or the unit is unknown, soft-deleted, or owned by another " +
        "user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

worksheets.openapi(createWorksheetRoute, async (c) => {
  assertPermission(c, { worksheet: ["create"] });
  const { title, unitId } = c.req.valid("json");
  const db = c.get("db");
  if (unitId != null) {
    await assertActiveUnit(db, unitId, c.get("userId"));
  }
  const row = await insertWorksheet(db, {
    id: crypto.randomUUID(),
    title,
    userId: c.get("userId"),
    unitId: unitId ?? null,
  });
  return c.json(toWorksheetJson(row), 201);
});

const getRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["worksheets"],
  summary: "Return one worksheet",
  description:
    "A unit delete detaches its active worksheets, so their unitId " +
    "becomes null.",
  security,
  request: { params: IdParamsSchema },
  responses: {
    200: {
      description: "The worksheet.",
      content: { "application/json": { schema: WorksheetSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Worksheet not found. The id is unknown, soft-deleted, or owned by another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

worksheets.openapi(getRoute, async (c) => {
  const { id } = c.req.valid("param");
  const db = c.get("db");
  const row = await findActiveWorksheet(db, id, ownerScope(c));
  if (!row) {
    throw notFound();
  }
  return c.json(toWorksheetJson(row), 200);
});

const patchRoute = createRoute({
  method: "patch",
  path: "/{id}",
  tags: ["worksheets"],
  summary: "Update the title, the publish flag, or the unit of one worksheet",
  description:
    "Requires the teacher or admin role on an owned worksheet. " +
    "Accepts an optional title, an optional isPublished flag, and an " +
    "optional unitId. At least one field must be present. A set " +
    "unitId must name an active unit of the same user. A null unitId " +
    "removes the assignment. While isPublished is true, the question " +
    "endpoints reject every question create, update, and delete of " +
    "this worksheet with 400. The title update, the delete endpoint, " +
    "and the unit update stay allowed while published. A unit delete " +
    "detaches its active worksheets, so their unitId becomes null.",
  security,
  request: {
    params: IdParamsSchema,
    body: {
      required: true,
      content: { "application/json": { schema: UpdateWorksheetInputSchema } },
    },
  },
  responses: {
    200: {
      description: "The worksheet after the update.",
      content: { "application/json": { schema: WorksheetSchema } },
    },
    400: {
      description:
        "The title is empty or longer than 255 characters, the body " +
        "is empty, or the unit is unknown, soft-deleted, or owned by " +
        "another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Worksheet not found. The id is unknown, soft-deleted, or owned by another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

worksheets.openapi(patchRoute, async (c) => {
  assertPermission(c, { worksheet: ["update"] });
  const { id } = c.req.valid("param");
  const { title, isPublished, unitId } = c.req.valid("json");
  const db = c.get("db");
  const existing = await findActiveWorksheet(db, id, ownerScope(c));
  if (!existing) {
    throw notFound();
  }
  if (unitId != null) {
    await assertActiveUnit(db, unitId, existing.userId);
  }
  const row = await updateWorksheet(db, {
    id,
    userId: existing.userId,
    title,
    isPublished,
    unitId,
  });
  if (!row) {
    throw notFound();
  }
  return c.json(toWorksheetJson(row), 200);
});

const moveRoute = createRoute({
  method: "patch",
  path: "/{id}/move",
  tags: ["worksheets"],
  summary: "Move one worksheet one step inside its unit",
  description:
    "Requires the teacher or admin role on an owned worksheet. " +
    "Swaps the stored position with the adjacent active worksheet in " +
    "the given direction. A published worksheet can move. A worksheet " +
    "without a unit cannot move.",
  security,
  request: {
    params: IdParamsSchema,
    body: {
      required: true,
      content: { "application/json": { schema: MoveWorksheetInputSchema } },
    },
  },
  responses: {
    200: {
      description: "The worksheet after the move.",
      content: { "application/json": { schema: WorksheetSchema } },
    },
    400: {
      description:
        "The direction is invalid, the worksheet has no unit, or no " +
        "adjacent active worksheet exists in that direction.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Worksheet not found. The id is unknown, soft-deleted, or owned by another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

worksheets.openapi(moveRoute, async (c) => {
  assertPermission(c, { worksheet: ["update"] });
  const { id } = c.req.valid("param");
  const { direction } = c.req.valid("json");
  const db = c.get("db");
  const row = await findActiveWorksheet(db, id, ownerScope(c));
  if (!row) {
    throw notFound();
  }
  if (row.unitId === null) {
    throw httpError(400, "Worksheet has no unit");
  }
  const unitId = row.unitId;

  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const active = await listActiveUnitWorksheets(db, unitId);
    const targetIndex = active.findIndex((item) => item.id === id);
    if (targetIndex === -1) {
      throw notFound();
    }
    const adjacentIndex =
      direction === "up" ? targetIndex - 1 : targetIndex + 1;
    if (adjacentIndex < 0 || adjacentIndex >= active.length) {
      throw httpError(
        400,
        direction === "up"
          ? "Worksheet is already at the top"
          : "Worksheet is already at the bottom",
      );
    }
    const target = active[targetIndex];
    const adjacent = active[adjacentIndex];
    const temporaryPosition =
      Math.max(...active.map((item) => item.position ?? 0)) + 1;
    try {
      const updated = await swapWorksheetPositions(db, {
        unitId,
        targetId: target.id,
        targetPosition: target.position!,
        adjacentId: adjacent.id,
        adjacentPosition: adjacent.position!,
        temporaryPosition,
      });
      if (!updated) {
        throw notFound();
      }
      return c.json(toWorksheetJson(updated), 200);
    } catch (error) {
      lastError = error;
      if (!isPositionConflict(error)) {
        throw error;
      }
    }
  }
  throw lastError;
});

const deleteRoute = createRoute({
  method: "delete",
  path: "/{id}",
  tags: ["worksheets"],
  summary: "Soft delete one worksheet",
  description:
    "Requires the teacher or admin role on an owned worksheet. " +
    "Sets deleted_at. The worksheet disappears from all responses. " +
    "The delete stays allowed while the worksheet is published.",
  security,
  request: { params: IdParamsSchema },
  responses: {
    204: { description: "The worksheet was deleted. The body is empty." },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Worksheet not found. The id is unknown, soft-deleted, or owned by another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

worksheets.openapi(deleteRoute, async (c) => {
  assertPermission(c, { worksheet: ["delete"] });
  const { id } = c.req.valid("param");
  const db = c.get("db");
  const existing = await findActiveWorksheet(db, id, ownerScope(c));
  if (!existing) {
    throw notFound();
  }
  const row = await softDeleteWorksheet(db, {
    id,
    userId: existing.userId,
  });
  if (!row) {
    throw notFound();
  }
  return c.body(null, 204);
});

const copyRoute = createRoute({
  method: "post",
  path: "/{id}/copy",
  tags: ["worksheets"],
  summary: "Copy one worksheet",
  description:
    "Requires the teacher or admin role on an owned worksheet. " +
    "Copies the active questions, options, and answer slots into a " +
    "new draft worksheet of the same owner. The title gets the " +
    "prefix 'Copy of '. The copy starts unpublished and copies no " +
    "submissions or badge settings.",
  security,
  request: { params: IdParamsSchema },
  responses: {
    201: {
      description: "The worksheet was copied.",
      content: { "application/json": { schema: WorksheetSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Worksheet not found. The id is unknown, soft-deleted, or owned by another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

worksheets.openapi(copyRoute, async (c) => {
  assertPermission(c, { worksheet: ["create"] });
  const { id } = c.req.valid("param");
  const db = c.get("db");
  const source = await findActiveWorksheet(db, id, ownerScope(c));
  if (!source) {
    throw notFound();
  }
  const row = await copyWorksheet(db, source);
  return c.json(toWorksheetJson(row), 201);
});

export default worksheets;
