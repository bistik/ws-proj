/**
 * Zod schemas for version 1 of the tracks API. The request schemas
 * validate the route input. The response schemas describe the output
 * in the OpenAPI document.
 */

import { z } from "@hono/zod-openapi";

// Body of the track create endpoint. The title is required. Whitespace
// only fails validation with 400.
export const CreateTrackInputSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .openapi({ example: "My track" }),
  })
  .openapi("CreateTrackInput");

// Body of the track update endpoint. Title and the primary flag are
// each optional. At least one field must be present.
export const UpdateTrackInputSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .openapi({ example: "My track" }),
    isPrimary: z.boolean().optional().openapi({
      example: true,
      description:
        "Set to make this the primary track of the user. The API " +
        "unsets the previous primary track in the same write.",
    }),
  })
  .refine(
    (body) => body.title !== undefined || body.isPrimary !== undefined,
    { message: "At least one of title and isPrimary is required" },
  )
  .openapi("UpdateTrackInput");

// Query parameters of the list endpoint.
export const TrackListQuerySchema = z.object({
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
        "Keep only tracks of this owner. An admin can filter by another " +
        "user. Other roles see only their own rows.",
    }),
});

// One track in a JSON response. deleted_at is internal. It is not
// here. The create, get, and patch routes return this shape.
export const TrackSchema = z
  .object({
    id: z.string().openapi({ example: "e7a1c4b2-3d56-4f8e-9a0b-1c2d3e4f5a6b" }),
    title: z.string().openapi({ example: "My track" }),
    userId: z.string().openapi({ example: "0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d" }),
    isPrimary: z.boolean().openapi({
      example: false,
      description:
        "True while the homepage of the mobile app shows this track.",
    }),
    createdAt: z.string().openapi({ format: "date-time" }),
    updatedAt: z.string().openapi({ format: "date-time" }),
  })
  .openapi("Track");

// One row of the list response. The list handler fills the unit count
// from the active units linked to the track.
export const TrackWithUnitCountSchema = TrackSchema.extend({
  unitCount: z.number().int().min(0).openapi({
    example: 2,
    description: "Active units linked to the track.",
  }),
  ownerName: z.string().openapi({ example: "Owner Name" }),
  ownerEmail: z.string().openapi({ example: "owner@example.com" }),
}).openapi("TrackWithUnitCount");

// Body of the list response.
export const TrackListSchema = z
  .object({
    tracks: z.array(TrackWithUnitCountSchema),
    page: z.number().int().min(1),
    limit: z.number().int().min(1).max(100),
    total: z.number().int().min(0),
  })
  .openapi("TrackList");

// Body of the add-unit endpoint. The unit must be active and belong to
// the same user.
export const AddTrackUnitInputSchema = z
  .object({
    unitId: z
      .string()
      .openapi({ example: "d2dcd8f5-9c36-49e7-8a9b-ebfb715151d0" }),
  })
  .openapi("AddTrackUnitInput");

// Body of the reorder-units endpoint. The array holds every unit of
// the track, in the new order, with at most 20 unit ids.
export const ReorderTrackUnitsInputSchema = z
  .object({
    unitIds: z
      .array(z.string())
      .max(20)
      .openapi({
        example: [
          "d2dcd8f5-9c36-49e7-8a9b-ebfb715151d0",
          "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
        ],
      }),
  })
  .openapi("ReorderTrackUnitsInput");

// Path parameter of the remove-unit endpoint.
export const UnitIdParamsSchema = z.object({
  unitId: z
    .string()
    .openapi({ example: "d2dcd8f5-9c36-49e7-8a9b-ebfb715151d0" }),
});

// One unit row of the track units list.
export const TrackUnitSchema = z
  .object({
    id: z.string().openapi({ example: "d2dcd8f5-9c36-49e7-8a9b-ebfb715151d0" }),
    title: z.string().openapi({ example: "My unit" }),
    trackPosition: z.number().int().min(1).openapi({
      example: 1,
      description: "Order of the unit inside the track. Starts at 1.",
    }),
  })
  .openapi("TrackUnit");

// Body of the track units list response. The reorder endpoint returns
// the same shape.
export const TrackUnitsListSchema = z
  .object({
    units: z.array(TrackUnitSchema),
  })
  .openapi("TrackUnitsList");

// Type of one track row in a JSON response.
export type TrackJson = z.infer<typeof TrackSchema>;
