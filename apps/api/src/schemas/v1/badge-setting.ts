// Zod schemas for version 1 of the badge-settings API. The body requires
// all three role fields. NULL `worksheet_id` is the global setting. A
// value is a worksheet override.

import { z } from "@hono/zod-openapi";

// Body and response of the shared badge setting. The three badge ids
// must be pairwise different.
export const BadgeSettingSchema = z
  .object({
    completionBadgeId: z
      .string()
      .trim()
      .min(1)
      .openapi({ example: "c4d0e1f2-9d22-8b3c-af50-2b3c4d5e6f70" }),
    silverBadgeId: z
      .string()
      .trim()
      .min(1)
      .openapi({ example: "d5e1f2a3-0e33-9c4d-bf61-3c4d5e6f7a81" }),
    goldBadgeId: z
      .string()
      .trim()
      .min(1)
      .openapi({ example: "e6f2a3b4-1f44-ad5e-8a72-4d5e6f7a8b92" }),
  })
  .openapi("BadgeSetting", {
    description:
      "The shared worksheet reward badge setting. NULL `worksheet_id` is the " +
      "global setting. A value is a worksheet override.",
  });

// Response of the read and save endpoints.
export const BadgeSettingResponseSchema = z
  .object({
    badgeSetting: BadgeSettingSchema.nullable(),
  })
  .openapi("BadgeSettingResponse");
