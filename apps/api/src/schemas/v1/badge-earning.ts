/**
 * Zod schemas for version 1 of the badge-earnings API.
 *
 * The request schemas validate the query of every route. The response
 * schemas describe the output in the generated OpenAPI document.
 * An invalid page, limit, or order fails validation with 400.
 *
 * Version 2 gets its own folder, src/schemas/v2. It can copy or extend
 * these schemas without changing version 1.
 */

import { z } from "@hono/zod-openapi";

// Query of the history endpoint.
export const BadgeEarningHistoryQuerySchema = z.object({
  page: z.coerce
    .number()
    .int()
    .min(1)
    .default(1)
    .openapi({ example: 1, description: "Page number. Starts at 1." }),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .default(10)
    .openapi({ example: 10, description: "Rows per page. 1 to 100." }),
  order: z
    .enum(["asc", "desc"])
    .default("desc")
    .openapi({
      example: "desc",
      description: "Sort order by earn time.",
    }),
  badgeId: z
    .string()
    .min(1)
    .optional()
    .openapi({
      example: "c4d0e1f2-9d22-8b3c-af50-2b3c4d5e6f70",
      description: "Show only the earns of this badge.",
    }),
});

// Query of the summary endpoint.
export const BadgeEarningSummaryQuerySchema = z.object({
  page: z.coerce
    .number()
    .int()
    .min(1)
    .default(1)
    .openapi({ example: 1, description: "Page number. Starts at 1." }),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .default(10)
    .openapi({ example: 10, description: "Rows per page. 1 to 100." }),
  order: z
    .enum(["asc", "desc"])
    .default("desc")
    .openapi({
      example: "desc",
      description: "Sort order. asc lists the newest last earn first.",
    }),
});

// One earn row in the history response.
export const BadgeEarningSchema = z
  .object({
    id: z.string().openapi({ example: "e1f2a3b4-5c6d-7e8f-9a0b-1c2d3e4f5a6b" }),
    badgeId: z
      .string()
      .openapi({ example: "c4d0e1f2-9d22-8b3c-af50-2b3c4d5e6f70" }),
    earnedAt: z.string().openapi({ format: "date-time" }),
    worksheetSubmissionId: z
      .string()
      .nullable()
      .openapi({
        example: null,
        description: "Null when no worksheet completion awarded the badge.",
      }),
  })
  .openapi("BadgeEarning");

// Body of the history response.
export const BadgeEarningHistorySchema = z
  .object({
    badgeEarnings: z.array(BadgeEarningSchema),
    page: z.number().int().min(1),
    limit: z.number().int().min(1).max(100),
    total: z.number().int().min(0),
  })
  .openapi("BadgeEarningHistory");

// One badge in the summary response. A soft-deleted badge stays here,
// because the learner earned it.
export const BadgeEarningSummarySchema = z
  .object({
    id: z.string().openapi({ example: "c4d0e1f2-9d22-8b3c-af50-2b3c4d5e6f70" }),
    title: z.string().openapi({ example: "Gold star" }),
    url: z.string().openapi({ example: "https://example.com/badge.png" }),
    count: z.number().int().min(1),
    firstEarnedAt: z.string().openapi({ format: "date-time" }),
    lastEarnedAt: z.string().openapi({ format: "date-time" }),
  })
  .openapi("BadgeEarningSummary");

// Body of the summary response.
export const BadgeEarningSummaryListSchema = z
  .object({
    badges: z.array(BadgeEarningSummarySchema),
    page: z.number().int().min(1),
    limit: z.number().int().min(1).max(100),
    total: z.number().int().min(0),
  })
  .openapi("BadgeEarningSummaryList");
