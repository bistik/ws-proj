/**
 * Version 1 of the badges REST endpoints.
 *
 * This app is mounted at /api/v1/badges by src/routes/v1/index.ts.
 * The OpenAPI document shows the full path, with the mount prefixes.
 *
 * Every route requires a Better Auth session. Send the session cookie or
 * an Authorization bearer token. Badges are shared between all admins.
 * A 404 means only an unknown or soft-deleted badge. A delete is a soft
 * delete. The session middleware of
 * src/routes/v1/session.ts authenticates the request before a handler
 * runs.
 *
 * Each route is a zod-openapi route. The zod schemas validate the input
 * and generate the OpenAPI document served at /api/openapi.json.
 */

import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import { findActiveBadge, listActiveBadges, type BadgeRow } from "../../db/badge/get-badge";
import { isBadgeUsedInBadgeSetting } from "../../db/badge-setting/get-badge-setting";
import { httpError } from "../../http-error";
import {
  insertBadge,
  softDeleteBadge,
  updateBadge,
} from "../../db/badge/mutate-badge";
import {
  BadgeImageError,
  badgeImageKey,
  badgeImageKeyFromUrl,
  deleteBadgeImage,
  publicBadgeImageUrl,
  putBadgeImage,
  validateBadgeImage,
  type BadgeImageType,
} from "../../utils/badge-image";
import { assertPermission, type Env } from "./session";
import { ErrorSchema, IdParamsSchema } from "../../schemas/v1/worksheet";
import {
  BadgeInputSchema,
  BadgeListQuerySchema,
  BadgeListSchema,
  BadgePatchInputSchema,
  BadgeSchema,
} from "../../schemas/v1/badge";

const badges = new OpenAPIHono<Env>({
  defaultHook: (result, c) => {
    if (!result.success) {
      return c.json(
        {
          error:
            result.error.issues[0]?.message ?? "Invalid request body",
        },
        400,
      );
    }
  },
});

// Both security schemes below are defined in src/routes/index.ts. One
// entry in the array means one allowed scheme. A request must satisfy
// bearerAuth or cookieAuth.
const security: Array<Record<string, string[]>> = [
  { bearerAuth: [] },
  { cookieAuth: [] },
];

// Throw 404. Used when a badge is missing or soft-deleted.
// The error body is JSON, like every error of this API.
const notFound = () => httpError(404, "Badge not found");

// Convert one badge row to JSON. Do not expose deleted_at. It is an
// internal column for the soft delete.
function toBadgeJson(row: BadgeRow) {
  return {
    id: row.id,
    title: row.title,
    url: row.url,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const listRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["badges"],
  summary: "List all active shared badges",
  description: "Admin only.",
  security,
  request: { query: BadgeListQuerySchema },
  responses: {
    200: {
      description: "One page of active badges.",
      content: { "application/json": { schema: BadgeListSchema } },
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

badges.openapi(listRoute, async (c) => {
  assertPermission(c, { badge: ["read"] });
  const { page, limit, order } = c.req.valid("query");
  const db = c.get("db");
  const { rows, total } = await listActiveBadges(db, {
    page,
    limit,
    order,
  });
  return c.json(
    {
      badges: rows.map((row) => toBadgeJson(row)),
      page,
      limit,
      total,
    },
    200,
  );
});

const createBadgeRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["badges"],
  summary: "Create a shared badge",
  description:
    "Admin only. The authenticated user becomes the creator.",
  security,
  request: {
    body: {
      required: true,
      content: { "multipart/form-data": { schema: BadgeInputSchema } },
    },
  },
  responses: {
    201: {
      description: "The badge was created.",
      content: { "application/json": { schema: BadgeSchema } },
    },
    400: {
      description:
        "The title or image is missing, invalid, or too large.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

badges.openapi(createBadgeRoute, async (c) => {
  assertPermission(c, { badge: ["create"] });
  const { title, image } = c.req.valid("form");

  let imageData: { bytes: Uint8Array; type: BadgeImageType };
  try {
    imageData = await validateBadgeImage(image);
  } catch (err) {
    if (err instanceof BadgeImageError) {
      throw httpError(400, err.message);
    }
    throw err;
  }

  const id = crypto.randomUUID();
  const key = badgeImageKey(id, imageData.type.ext);
  await putBadgeImage(
    c.env.STATIC_BUCKET,
    key,
    imageData.bytes,
    imageData.type,
  );

  const db = c.get("db");
  try {
    const row = await insertBadge(db, {
      id,
      title,
      url: publicBadgeImageUrl(c.env.PUBLIC_BADGE_IMAGE_BASE_URL, key),
      createdBy: c.get("userId"),
    });
    return c.json(toBadgeJson(row), 201);
  } catch (err) {
    await deleteBadgeImage(c.env.STATIC_BUCKET, key);
    throw err;
  }
});

const getRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["badges"],
  summary: "Return one badge",
  description: "Admin only.",
  security,
  request: { params: IdParamsSchema },
  responses: {
    200: {
      description: "The badge.",
      content: { "application/json": { schema: BadgeSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Badge not found. The id is unknown or soft-deleted.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

badges.openapi(getRoute, async (c) => {
  assertPermission(c, { badge: ["read"] });
  const { id } = c.req.valid("param");
  const db = c.get("db");
  const row = await findActiveBadge(db, id);
  if (!row) {
    throw notFound();
  }
  return c.json(toBadgeJson(row), 200);
});

const patchRoute = createRoute({
  method: "patch",
  path: "/{id}",
  tags: ["badges"],
  summary: "Update the title and the image of one badge",
  description:
    "Admin only. Each field is optional, but the body needs at least one. An " +
    "absent field stays unchanged.",
  security,
  request: {
    params: IdParamsSchema,
    body: {
      required: true,
      content: { "multipart/form-data": { schema: BadgePatchInputSchema } },
    },
  },
  responses: {
    200: {
      description: "The badge after the update.",
      content: { "application/json": { schema: BadgeSchema } },
    },
    400: {
      description:
        "The body has no field, or the title or image is invalid.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Badge not found. The id is unknown or soft-deleted.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

badges.openapi(patchRoute, async (c) => {
  assertPermission(c, { badge: ["update"] });
  const { id } = c.req.valid("param");
  const { title, image } = c.req.valid("form");
  const db = c.get("db");

  const existing = await findActiveBadge(db, id);
  if (!existing) {
    throw notFound();
  }

  let newKey: string | undefined;
  if (image) {
    let imageData: { bytes: Uint8Array; type: BadgeImageType };
    try {
      imageData = await validateBadgeImage(image);
    } catch (err) {
      if (err instanceof BadgeImageError) {
        throw httpError(400, err.message);
      }
      throw err;
    }
    newKey = badgeImageKey(id, imageData.type.ext, crypto.randomUUID());
    await putBadgeImage(
      c.env.STATIC_BUCKET,
      newKey,
      imageData.bytes,
      imageData.type,
    );
  }

  let row;
  try {
    row = await updateBadge(db, {
      id,
      title,
      url: newKey
        ? publicBadgeImageUrl(c.env.PUBLIC_BADGE_IMAGE_BASE_URL, newKey)
        : undefined,
    });
  } catch (err) {
    if (newKey) {
      await deleteBadgeImage(c.env.STATIC_BUCKET, newKey);
    }
    throw err;
  }
  if (!row) {
    if (newKey) {
      await deleteBadgeImage(c.env.STATIC_BUCKET, newKey);
    }
    throw notFound();
  }

  if (newKey) {
    const oldKey = badgeImageKeyFromUrl(
      c.env.PUBLIC_BADGE_IMAGE_BASE_URL,
      existing.url,
      id,
    );
    if (oldKey) {
      await deleteBadgeImage(c.env.STATIC_BUCKET, oldKey);
    }
  }
  return c.json(toBadgeJson(row), 200);
});

const deleteRoute = createRoute({
  method: "delete",
  path: "/{id}",
  tags: ["badges"],
  summary: "Soft delete one badge",
  description:
    "Admin only. Sets deleted_at. The badge disappears from all responses. The " +
    "row stays in the database, so a future restore stays possible.",
  security,
  request: { params: IdParamsSchema },
  responses: {
    204: { description: "The badge was deleted. The body is empty." },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Badge not found. The id is unknown or soft-deleted.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    409: {
      description:
        "The badge is used in a badge setting and cannot be deleted.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

badges.openapi(deleteRoute, async (c) => {
  assertPermission(c, { badge: ["delete"] });
  const { id } = c.req.valid("param");
  const db = c.get("db");
  const existing = await findActiveBadge(db, id);
  if (!existing) {
    throw notFound();
  }
  if (await isBadgeUsedInBadgeSetting(db, id)) {
    throw httpError(
      409,
      "Badge is used in the worksheet reward badge setting and cannot be deleted.",
    );
  }
  const row = await softDeleteBadge(db, { id });
  if (!row) {
    throw notFound();
  }
  return c.body(null, 204);
});

export default badges;
