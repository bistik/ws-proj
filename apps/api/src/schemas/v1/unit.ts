/**
 * Zod schemas for version 1 of the units API.
 *
 * The request schemas validate the input of every route. The response
 * schemas describe the output in the generated OpenAPI document.
 *
 * A unit title is 1 to 200 characters after the trim. The limit is
 * lower than the worksheet limit, so a unit title stays short in the
 * UI. A longer title fails validation with 400.
 *
 * Version 2 gets its own folder, src/schemas/v2. It can copy or extend
 * these schemas without changing version 1.
 */

import { z } from "@hono/zod-openapi";

// Title in a request body for create and update. Whitespace only fails
// validation with 400, not with a database error.
export const UnitTitleInputSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .openapi({ example: "My unit" }),
  })
  .openapi("UnitTitleInput");

// Query parameters of the list endpoint.
export const UnitListQuerySchema = z.object({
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

// One unit in a JSON response. deleted_at is internal. It is not
// here. The create, get, and patch routes return this shape.
export const UnitSchema = z
  .object({
    id: z.string().openapi({ example: "c4d0e1f2-9d22-8b3c-af50-2b3c4d5e6f70" }),
    title: z.string().openapi({ example: "My unit" }),
    userId: z.string().openapi({ example: "0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d" }),
    createdAt: z.string().openapi({ format: "date-time" }),
    updatedAt: z.string().openapi({ format: "date-time" }),
  })
  .openapi("Unit");

// One row of the list response. The list handler fills the worksheet
// count from the active worksheets linked to the unit.
export const UnitWithWorksheetsSchema = UnitSchema.extend({
  worksheetCount: z.number().int().min(0).openapi({
    example: 2,
    description: "Active worksheets linked to the unit.",
  }),
}).openapi("UnitWithWorksheets");

// Body of the list response.
export const UnitListSchema = z
  .object({
    units: z.array(UnitWithWorksheetsSchema),
    page: z.number().int().min(1),
    limit: z.number().int().min(1).max(100),
    total: z.number().int().min(0),
  })
  .openapi("UnitList");

// Type of one unit row in a JSON response.
export type UnitJson = z.infer<typeof UnitSchema>;
