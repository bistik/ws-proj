// Version 1 of the badge-settings REST endpoints, mounted at
// /api/v1/badge-settings. The session middleware authenticates each
// request. Any signed-in admin can read and replace the shared setting.

import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import { findActiveBadge } from "../../db/badge/get-badge";
import {
  findGlobalBadgeSetting,
  type BadgeSettingRow,
} from "../../db/badge-setting/get-badge-setting";
import { saveGlobalBadgeSetting } from "../../db/badge-setting/mutate-badge-setting";
import { httpError } from "../../http-error";
import { ErrorSchema } from "../../schemas/v1/worksheet";
import {
  BadgeSettingResponseSchema,
  BadgeSettingSchema,
} from "../../schemas/v1/badge-setting";
import { assertPermission, type Env } from "./session";

const badgeSettings = new OpenAPIHono<Env>({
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

const NULL_RULE =
  "NULL `worksheet_id` is the global setting. A value is a worksheet override.";

// Convert one badge_setting row to the public JSON shape.
function toBadgeSettingJson(row: BadgeSettingRow) {
  return {
    completionBadgeId: row.completionBadgeId,
    silverBadgeId: row.silverBadgeId,
    goldBadgeId: row.goldBadgeId,
  };
}

const getRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["badges"],
  summary: "Read the shared worksheet reward badge setting",
  description: `Return the global badge setting, or null when no setting exists. ${NULL_RULE}`,
  security,
  responses: {
    200: {
      description: "The global badge setting, or null when none exists.",
      content: {
        "application/json": { schema: BadgeSettingResponseSchema },
      },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

badgeSettings.openapi(getRoute, async (c) => {
  const row = await findGlobalBadgeSetting(c.get("db"));
  return c.json(
    { badgeSetting: row ? toBadgeSettingJson(row) : null },
    200,
  );
});

const putRoute = createRoute({
  method: "put",
  path: "/",
  tags: ["badges"],
  summary: "Create or replace the shared worksheet reward badge setting",
  description:
    "Admin only. Insert the global badge setting on the first save " +
    `and update it on later saves. ${NULL_RULE}`,
  security,
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: BadgeSettingSchema } },
    },
  },
  responses: {
    200: {
      description: "The saved global badge setting.",
      content: {
        "application/json": { schema: BadgeSettingResponseSchema },
      },
    },
    400: {
      description:
        "A badge role is missing, a badge is unknown or deleted, or two roles use the same badge.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

badgeSettings.openapi(putRoute, async (c) => {
  assertPermission(c, { badgeSetting: ["update"] });
  const setting = c.req.valid("json");
  const ids = [
    setting.completionBadgeId,
    setting.silverBadgeId,
    setting.goldBadgeId,
  ];

  if (new Set(ids).size !== ids.length) {
    throw httpError(
      400,
      "Each badge role must use a different shared badge.",
    );
  }

  const db = c.get("db");
  for (const id of ids) {
    const badgeRow = await findActiveBadge(db, id);
    if (!badgeRow) {
      throw httpError(400, "A chosen badge does not exist or is deleted.");
    }
  }

  const row = await saveGlobalBadgeSetting(db, {
    ...setting,
    userId: c.get("userId"),
  });
  return c.json({ badgeSetting: toBadgeSettingJson(row) }, 200);
});

export default badgeSettings;
