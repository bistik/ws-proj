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

// Body of the track owner assignment create endpoint. isActive defaults
// to true.
export const AssignTrackUserInputSchema = z
  .object({
    userId: z
      .string()
      .openapi({ example: "0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d" }),
    isActive: z
      .boolean()
      .optional()
      .default(true)
      .openapi({
        example: true,
        description: "Make this the active assignment of the target user.",
      }),
  })
  .openapi("AssignTrackUserInput");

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

// Query parameters of the track assignment list of one track.
export const TrackAssignmentTrackListQuerySchema = z.object({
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

// Path parameter of the track assignment delete endpoint.
export const AssignmentIdParamsSchema = z.object({
  assignmentId: z
    .string()
    .openapi({ example: "e7a1c4b2-3d56-4f8e-9a0b-1c2d3e4f5a6b" }),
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

// One assignment of a track returned to a track owner, with the user
// fields of the target user.
export const TrackAssignmentWithUserSchema = TrackAssignmentSchema.extend({
  userName: z.string().openapi({ example: "Bob Learner" }),
  userEmail: z.string().openapi({ example: "bob@example.com" }),
}).openapi("TrackAssignmentWithUser");

// Body of the assignment list response.
export const TrackAssignmentListSchema = z
  .object({
    assignments: z.array(TrackAssignmentSchema),
    page: z.number().int().min(1),
    limit: z.number().int().min(1).max(100),
    total: z.number().int().min(0),
  })
  .openapi("TrackAssignmentList");

// One worksheet of a track outline. Internal columns are not here.
export const TrackOutlineWorksheetSchema = z
  .object({
    id: z.string().openapi({ example: "c4d0e1f2-9d22-8b3c-af50-2b3c4d5e6f70" }),
    title: z.string().openapi({ example: "Title of worksheet" }),
    status: z
      .enum(["in_progress", "submitted", "graded"])
      .nullable()
      .openapi({ example: "graded" }),
  })
  .openapi("TrackOutlineWorksheet");

// One unit of a track outline with its worksheets.
export const TrackOutlineUnitSchema = z
  .object({
    id: z.string().openapi({ example: "d2dcd8f5-9c36-49e7-8a9b-ebfb715151d0" }),
    title: z.string().openapi({ example: "Title of unit" }),
    worksheets: z.array(TrackOutlineWorksheetSchema),
  })
  .openapi("TrackOutlineUnit");

// Body of the latest track assignment outline.
export const TrackOutlineSchema = z
  .object({
    trackId: z.string().openapi({
      example: "b3f9c2e0-8c11-7a2d-9e4f-1a2b3c4d5e6f",
    }),
    trackTitle: z.string().openapi({ example: "Title of track" }),
    units: z.array(TrackOutlineUnitSchema),
  })
  .openapi("TrackOutline");

// Body of the assignment list response of one track.
export const TrackAssignmentWithUserListSchema = z
  .object({
    assignments: z.array(TrackAssignmentWithUserSchema),
    page: z.number().int().min(1),
    limit: z.number().int().min(1).max(100),
    total: z.number().int().min(0),
  })
  .openapi("TrackAssignmentWithUserList");
