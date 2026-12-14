/**
 * Zod schemas for version 1 of the badges API.
 *
 * The request schemas validate the input of every route. The response
 * schemas describe the output in the generated OpenAPI document.
 *
 * A badge title is 1 to 200 characters after the trim. A badge url is
 * an http or https URL after the trim. An invalid title or url fails
 * validation with 400.
 *
 * Version 2 gets its own folder, src/schemas/v2. It can copy or extend
 * these schemas without changing version 1.
 */

import { z } from "@hono/zod-openapi";

// Title in a request body. Whitespace only fails validation with 400.
const TitleSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .openapi({ example: "Gold star" });

// Image URL in a request body. Only http and https pass validation.
const UrlSchema = z
  .string()
  .trim()
  .url({ protocol: /^https?$/ })
  .openapi({ example: "https://example.com/badge.png" });

// Body of the badge create endpoint.
export const BadgeInputSchema = z
  .object({
    title: TitleSchema,
    url: UrlSchema,
  })
  .openapi("BadgeInput");

// Body of the badge patch endpoint. Each field is optional, but the
// body needs at least one. An absent field stays unchanged.
export const BadgePatchInputSchema = z
  .object({
    title: TitleSchema.optional(),
    url: UrlSchema.optional(),
  })
  .refine(
    (body) => body.title !== undefined || body.url !== undefined,
    { message: "The body needs a title or a url." },
  )
  .openapi("BadgePatchInput");

// Query parameters of the list endpoint.
export const BadgeListQuerySchema = z.object({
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
      description: "Sort order by creation date.",
    }),
});

// One badge in a JSON response. deleted_at is internal. It is not
// here. The create, get, and patch routes return this shape.
export const BadgeSchema = z
  .object({
    id: z.string().openapi({ example: "c4d0e1f2-9d22-8b3c-af50-2b3c4d5e6f70" }),
    title: z.string().openapi({ example: "Gold star" }),
    url: z.string().openapi({ example: "https://example.com/badge.png" }),
    userId: z.string().openapi({ example: "0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d" }),
    createdAt: z.string().openapi({ format: "date-time" }),
    updatedAt: z.string().openapi({ format: "date-time" }),
  })
  .openapi("Badge");

// Body of the list response.
export const BadgeListSchema = z
  .object({
    badges: z.array(BadgeSchema),
    page: z.number().int().min(1),
    limit: z.number().int().min(1).max(100),
    total: z.number().int().min(0),
  })
  .openapi("BadgeList");

// Type of one badge row in a JSON response.
export type BadgeJson = z.infer<typeof BadgeSchema>;
