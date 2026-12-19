/**
 * Zod schemas for version 1 of the track assignments API. The request
 * schemas validate the input. The response schemas describe the output
 * in the OpenAPI document.
 */

import { z } from "@hono/zod-openapi";

// Body of the assignment create endpoint. isActive defaults to true.
export const CreateTrackAssignmentInputSchema = z
  .object({
    trackId: z
      .string()
      .openapi({ example: "e7a1c4b2-3d56-4f8e-9a0b-1c2d3e4f5a6b" }),
    isActive: z
      .boolean()
      .optional()
      .default(true)
      .openapi({
        example: true,
        description: "Make this the active assignment of the learner.",
      }),
  })
  .openapi("CreateTrackAssignmentInput");

// Body of the assignment update endpoint.
export const UpdateTrackAssignmentInputSchema = z
  .object({
    isActive: z.boolean().openapi({
      example: true,
      description:
        "True makes this the only active assignment of the learner. " +
        "The API unsets the previous active assignment in the same write.",
    }),
  })
  .openapi("UpdateTrackAssignmentInput");

// Query parameters of the assignment list endpoint.
export const TrackAssignmentListQuerySchema = z.object({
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
  isActive: z
    .enum(["true", "false"])
    .optional()
    .openapi({
      example: "true",
      description: "Filter by the active flag of the assignment.",
    }),
});

// One assignment in a JSON response. deleted_at is internal. It is not
// here.
export const TrackAssignmentSchema = z
  .object({
    id: z.string().openapi({ example: "e7a1c4b2-3d56-4f8e-9a0b-1c2d3e4f5a6b" }),
    userId: z.string().openapi({ example: "0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d" }),
    trackId: z.string().openapi({ example: "b3f9c2e0-8c11-7a2d-9e4f-1a2b3c4d5e6f" }),
    isActive: z.boolean().openapi({
      example: true,
      description: "True while this is the active assignment of the learner.",
    }),
    trackTitle: z.string().openapi({ example: "Math" }),
    createdAt: z.string().openapi({ format: "date-time" }),
    updatedAt: z.string().openapi({ format: "date-time" }),
  })
  .openapi("TrackAssignment");

// Body of the assignment list response.
export const TrackAssignmentListSchema = z
  .object({
    assignments: z.array(TrackAssignmentSchema),
    page: z.number().int().min(1),
    limit: z.number().int().min(1).max(100),
    total: z.number().int().min(0),
  })
  .openapi("TrackAssignmentList");
