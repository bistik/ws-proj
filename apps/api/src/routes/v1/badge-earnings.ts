/**
 * Version 1 of the badge-earnings REST endpoints.
 *
 * This app is mounted at /api/v1/badge-earnings by
 * src/routes/v1/index.ts. The OpenAPI document shows the full path,
 * with the mount prefixes.
 *
 * Every route requires a Better Auth session. Send the session cookie
 * or an Authorization bearer token. Each route reads only the earns
 * of the authenticated user. The session middleware of
 * src/routes/v1/session.ts authenticates the request before a handler
 * runs.
 *
 * There is no write route here: the award logic is a later issue.
 *
 * Each route is a zod-openapi route. The zod schemas validate the
 * input and generate the OpenAPI document served at /api/openapi.json.
 */

import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import {
  listBadgeEarnings,
  summarizeBadgeEarnings,
} from "../../db/badge-earning/get-badge-earning";
import { ErrorSchema } from "../../schemas/v1/worksheet";
import {
  BadgeEarningHistoryQuerySchema,
  BadgeEarningHistorySchema,
  BadgeEarningSummaryListSchema,
  BadgeEarningSummaryQuerySchema,
} from "../../schemas/v1/badge-earning";
import type { Env } from "./session";

const badgeEarnings = new OpenAPIHono<Env>();

// Both security schemes below are defined in src/routes/index.ts.
// One entry in the array means one allowed scheme. A request must
// satisfy bearerAuth or cookieAuth.
const security: Array<Record<string, string[]>> = [
  { bearerAuth: [] },
  { cookieAuth: [] },
];

// Convert a unix timestamp in seconds to an ISO date string.
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

const historyRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["badge-earnings"],
  summary: "List the earn history of the authenticated user",
  description:
    "One row per earn, sorted by earn time. The order breaks ties " +
    "with the id.",
  security,
  request: { query: BadgeEarningHistoryQuerySchema },
  responses: {
    200: {
      description: "One page of earns.",
      content: {
        "application/json": { schema: BadgeEarningHistorySchema },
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
  },
});

badgeEarnings.openapi(historyRoute, async (c) => {
  const { page, limit, order, badgeId } = c.req.valid("query");
  const db = c.get("db");
  const { rows, total } = await listBadgeEarnings(db, c.get("userId"), {
    page,
    limit,
    order,
    badgeId,
  });
  return c.json(
    {
      badgeEarnings: rows.map((row) => ({
        id: row.id,
        badgeId: row.badgeId,
        earnedAt: row.earnedAt.toISOString(),
        worksheetSubmissionId: row.worksheetSubmissionId,
      })),
      page,
      limit,
      total,
    },
    200,
  );
});

const summaryRoute = createRoute({
  method: "get",
  path: "/summary",
  tags: ["badge-earnings"],
  summary: "Summarize the earned badges of the authenticated user",
  description:
    "One row per badge with the count and the first and last earn " +
    "time. asc lists the badge with the oldest last earn first, desc " +
    "the newest first. The order breaks ties with the badge id. A " +
    "soft-deleted badge stays in the summary, because the learner " +
    "earned it.",
  security,
  request: { query: BadgeEarningSummaryQuerySchema },
  responses: {
    200: {
      description: "One page of badge summaries.",
      content: {
        "application/json": { schema: BadgeEarningSummaryListSchema },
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
  },
});

badgeEarnings.openapi(summaryRoute, async (c) => {
  const { page, limit, order } = c.req.valid("query");
  const db = c.get("db");
  const { rows, total } = await summarizeBadgeEarnings(db, c.get("userId"), {
    page,
    limit,
    order,
  });
  return c.json(
    {
      badges: rows.map((row) => ({
        id: row.id,
        title: row.title,
        url: row.url,
        count: row.count,
        firstEarnedAt: iso(row.firstEarnedAt),
        lastEarnedAt: iso(row.lastEarnedAt),
      })),
      page,
      limit,
      total,
    },
    200,
  );
});

export default badgeEarnings;
