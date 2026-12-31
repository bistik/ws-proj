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

// Title in a create request body. Whitespace only fails validation
// with 400, not with a database error.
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

// Body of the unit update endpoint. Title and track are each
// optional. At least one field must be present.
export const UpdateUnitInputSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .openapi({ example: "My unit" }),
    trackId: z
      .string()
      .nullable()
      .optional()
      .openapi({
        example: "e7a1c4b2-3d56-4f8e-9a0b-1c2d3e4f5a6b",
        description:
          "Assigns the unit to an active track of the same user. Null " +
          "removes the assignment.",
      }),
  })
  .refine((body) => body.title !== undefined || body.trackId !== undefined, {
    message: "At least one of title and trackId is required",
  })
  .openapi("UpdateUnitInput");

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
  userId: z
    .string()
    .optional()
    .openapi({
      example: "0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d",
      description:
        "Keep only units of this owner. An admin can filter by another " +
        "user. Other roles see only their own rows.",
    }),
});

// One unit in a JSON response. deleted_at is internal. It is not
// here. The create and patch routes return this shape. The get route
// returns UnitWithTrackSchema.
export const UnitSchema = z
  .object({
    id: z.string().openapi({ example: "c4d0e1f2-9d22-8b3c-af50-2b3c4d5e6f70" }),
    title: z.string().openapi({ example: "My unit" }),
    userId: z.string().openapi({ example: "0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d" }),
    trackId: z
      .string()
      .nullable()
      .openapi({
        example: "e7a1c4b2-3d56-4f8e-9a0b-1c2d3e4f5a6b",
        description:
          "Track of the unit. Null means the unit belongs to no track.",
      }),
    createdAt: z.string().openapi({ format: "date-time" }),
    updatedAt: z.string().openapi({ format: "date-time" }),
  })
  .openapi("Unit");

// One unit in the get response. trackTitle comes from the active
// track of the unit and is null when the track is missing or deleted.
export const UnitWithTrackSchema = UnitSchema.extend({
  trackTitle: z.string().nullable().openapi({
    example: "My track",
    description:
      "Title of the active track of the unit. Null means the unit " +
      "has no active track.",
  }),
}).openapi("UnitWithTrack");

// One row of the list response. The list handler fills the worksheet
// count from the active worksheets linked to the unit.
export const UnitWithWorksheetsSchema = UnitSchema.extend({
  worksheetCount: z.number().int().min(0).openapi({
    example: 2,
    description: "Active worksheets linked to the unit.",
  }),
  ownerName: z.string().openapi({ example: "Owner Name" }),
  ownerEmail: z.string().openapi({ example: "owner@example.com" }),
  trackTitle: z.string().nullable().openapi({
    example: "My track",
    description:
      "Title of the active track of the unit. Null means the unit " +
      "has no active track.",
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
