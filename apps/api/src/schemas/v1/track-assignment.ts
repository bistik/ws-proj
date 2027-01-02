/**
 * Zod schemas for version 1 of the track assignments API. The request
 * schemas validate the input. The response schemas describe the output
 * in the OpenAPI document.
 */

import { z } from "@hono/zod-openapi";

// Body of the assignment create endpoint. A new assignment is always
// current for the learner.
export const CreateTrackAssignmentInputSchema = z
  .object({
    trackId: z
      .string()
      .openapi({ example: "e7a1c4b2-3d56-4f8e-9a0b-1c2d3e4f5a6b" }),
  })
  .openapi("CreateTrackAssignmentInput");

// Body of the track owner assignment create endpoint. A new share is
// pending until the target user accepts it.
export const AssignTrackUserInputSchema = z
  .object({
    userId: z
      .string()
      .openapi({ example: "0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d" }),
  })
  .openapi("AssignTrackUserInput");

// Body of the assignment update endpoint. Provide either isActive or
// status.
export const UpdateTrackAssignmentInputSchema = z
  .object({
    isActive: z
      .boolean()
      .optional()
      .openapi({
        example: true,
        description:
          "The current-track flag of the assignment. True selects an " +
          "accepted row as current and clears the previous current row " +
          "in the same write. False clears the current flag.",
      }),
    status: z
      .enum(["accepted", "declined"])
      .optional()
      .openapi({
        example: "accepted",
        description:
          "Accepted accepts a pending share and makes it current. " +
          "Declined soft-deletes a pending share.",
      }),
  })
  .refine(
    (body) =>
      (body.isActive === undefined) !== (body.status === undefined),
    { message: "Provide either isActive or status" },
  )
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
      description: "Filter by the current-track flag of the assignment.",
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
      description:
        "The current-track flag. True while this is the current accepted " +
        "assignment of the learner.",
    }),
    status: z.enum(["pending", "accepted"]).openapi({
      example: "accepted",
      description:
        "Pending shares wait for the target user to accept. Accepted " +
        "assignments are available tracks.",
    }),
    acceptedAt: z
      .string()
      .nullable()
      .openapi({ format: "date-time", example: null }),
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

// One accepted assignment returned in the admin user tracks list.
export const UserTrackAssignmentSchema = z
  .object({
    id: z.string().openapi({ example: "e7a1c4b2-3d56-4f8e-9a0b-1c2d3e4f5a6b" }),
    trackId: z.string().openapi({ example: "b3f9c2e0-8c11-7a2d-9e4f-1a2b3c4d5e6f" }),
    trackTitle: z.string().openapi({ example: "Math" }),
    status: z.enum(["pending", "accepted"]).openapi({ example: "accepted" }),
    isActive: z.boolean().openapi({ example: true }),
  })
  .openapi("UserTrackAssignment");

// Body of the accepted tracks response of one user.
export const UserTrackAssignmentListSchema = z
  .object({
    assignments: z.array(UserTrackAssignmentSchema),
  })
  .openapi("UserTrackAssignmentList");

// One worksheet of a track outline. Internal columns are not here.
export const TrackOutlineWorksheetSchema = z
  .object({
    id: z.string().openapi({ example: "c4d0e1f2-9d22-8b3c-af50-2b3c4d5e6f70" }),
    title: z.string().openapi({ example: "Title of worksheet" }),
    isDone: z.boolean().openapi({ example: true }),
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

// One pending outgoing share of a track owner.
export const OutgoingTrackShareSchema = z
  .object({
    id: z.string().openapi({ example: "e7a1c4b2-3d56-4f8e-9a0b-1c2d3e4f5a6b" }),
    trackId: z.string().openapi({ example: "b3f9c2e0-8c11-7a2d-9e4f-1a2b3c4d5e6f" }),
    trackTitle: z.string().openapi({ example: "Math" }),
    userId: z.string().openapi({ example: "0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d" }),
    userName: z.string().openapi({ example: "Bob Learner" }),
    status: z.enum(["pending"]).openapi({ example: "pending" }),
    createdAt: z.string().openapi({ format: "date-time" }),
  })
  .openapi("OutgoingTrackShare");

// Body of the outgoing pending share list response.
export const OutgoingTrackShareListSchema = z
  .object({
    assignments: z.array(OutgoingTrackShareSchema),
    page: z.number().int().min(1),
    limit: z.number().int().min(1).max(100),
    total: z.number().int().min(0),
  })
  .openapi("OutgoingTrackShareList");

// Body of the assignment list response of one track.
export const TrackAssignmentWithUserListSchema = z
  .object({
    assignments: z.array(TrackAssignmentWithUserSchema),
    page: z.number().int().min(1),
    limit: z.number().int().min(1).max(100),
    total: z.number().int().min(0),
  })
  .openapi("TrackAssignmentWithUserList");
