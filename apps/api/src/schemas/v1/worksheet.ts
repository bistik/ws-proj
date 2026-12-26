/**
 * Zod schemas for version 1 of the worksheets API.
 *
 * The request schemas validate the input of every route. The response
 * schemas describe the output in the generated OpenAPI document.
 *
 * Invalid query values no longer fall back to a default. They fail
 * validation with 400. Missing values use the schema default.
 *
 * Version 2 gets its own folder, src/schemas/v2. It can copy or extend
 * these schemas without changing version 1.
 */

import { z } from "@hono/zod-openapi";

// Path parameter for one worksheet.
export const IdParamsSchema = z.object({
  id: z
    .string()
    .openapi({ example: "b3f9c2e0-8c11-7a2d-9e4f-1a2b3c4d5e6f" }),
});

// Body of the worksheet create endpoint. The title is required and the
// unit is optional. Whitespace only fails. The length limit protects
// the D1 statement size.
export const CreateWorksheetInputSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1)
      .max(255)
      .openapi({ example: "My worksheet" }),
    unitId: z
      .string()
      .nullable()
      .optional()
      .openapi({
        example: "d2dcd8f5-9c36-49e7-8a9b-ebfb715151d0",
        description:
          "Optional unit of the worksheet. The unit must be active and " +
          "belong to the same user. Null or missing creates a " +
          "worksheet without a unit.",
      }),
  })
  .openapi("CreateWorksheetInput");

// Body of the worksheet update endpoint. Title, publish flag, and unit
// are each optional. At least one field must be present.
export const UpdateWorksheetInputSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1)
      .max(255)
      .optional()
      .openapi({ example: "My worksheet" }),
    isPublished: z
      .boolean()
      .optional()
      .openapi({
        example: true,
        description:
          "Set to publish the worksheet, unset to unpublish it. Both " +
          "work at any time. Title update and delete stay allowed " +
          "while published.",
      }),
    unitId: z
      .string()
      .nullable()
      .optional()
      .openapi({
        example: "d2dcd8f5-9c36-49e7-8a9b-ebfb715151d0",
        description:
          "Assigns the worksheet to an active unit of the same user. " +
          "Null removes the assignment. The unit update stays allowed " +
          "while published.",
      }),
  })
  .refine(
    (body) =>
      body.title !== undefined ||
      body.isPublished !== undefined ||
      body.unitId !== undefined,
    {
      message: "At least one of title, isPublished, and unitId is required",
    },
  )
  .openapi("UpdateWorksheetInput");

// Query parameters of the list endpoint.
export const ListQuerySchema = z.object({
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
    .enum(["asc", "desc", "latest_submission", "position"])
    .default("desc")
    .openapi({
      example: "desc",
      description:
        "Sort order by creation date. latest_submission sorts by the " +
        "newest submission of the worksheet, newest first. position " +
        "sorts by unit position and requires unitId. Worksheets " +
        "without a submission sort last.",
    }),
  // The transport is a string, so the two string forms are the
  // values. The route maps them to a boolean.
  hasSubmissions: z
    .enum(["true", "false"])
    .optional()
    .openapi({
      example: "true",
      description:
        "Set to true to return only worksheets with at least one " +
        "submission row, in any status.",
    }),
  unitId: z
    .string()
    .min(1)
    .optional()
    .openapi({
      example: "d2dcd8f5-9c36-49e7-8a9b-ebfb715151d0",
      description:
        "Set to return only the worksheets that point at this unit. " +
        "The filter checks the stored unit_id value only. It does not " +
        "check that the unit is active.",
    }),
})
  .refine(
    (query) => query.order !== "position" || query.unitId !== undefined,
    {
      message: "order=position requires unitId",
    },
  )
  .openapi("ListQuery");

// One worksheet in a JSON response. deleted_at is internal. It is not
// here. The create, get, and patch routes return this shape.
export const WorksheetSchema = z
  .object({
    id: z.string().openapi({ example: "b3f9c2e0-8c11-7a2d-9e4f-1a2b3c4d5e6f" }),
    title: z.string().openapi({ example: "My worksheet" }),
    userId: z.string().openapi({ example: "0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d" }),
    unitId: z
      .string()
      .nullable()
      .openapi({
        example: "d2dcd8f5-9c36-49e7-8a9b-ebfb715151d0",
        description:
          "Unit of the worksheet. Null means it belongs to no unit. " +
          "A unit delete detaches its active worksheets and sets this " +
          "field to null.",
      }),
    position: z
      .number()
      .int()
      .min(1)
      .nullable()
      .openapi({
        example: 1,
        description: "Rank inside the parent unit. Null when unitId is null.",
      }),
    isPublished: z.boolean().openapi({
      example: false,
      description:
        "While true, the API rejects question mutations of the worksheet.",
    }),
    createdAt: z.string().openapi({ format: "date-time" }),
    updatedAt: z.string().openapi({ format: "date-time" }),
  })
  .openapi("Worksheet");

// One row of the list response. The list handler fills the two
// submission fields from the submissions of the worksheet.
export const WorksheetWithSubmissionsSchema = WorksheetSchema.extend({
  submissionCount: z.number().int().min(0).openapi({
    example: 2,
    description: "Submission rows of the worksheet, in any status.",
  }),
  latestSubmissionAt: z
    .string()
    .nullable()
    .openapi({
      example: "2026-12-10T12:00:00.000Z",
      format: "date-time",
      description: "Newest submission of the worksheet. Null without one.",
    }),
}).openapi("WorksheetWithSubmissions");

// Body of the list response.
export const WorksheetListSchema = z
  .object({
    worksheets: z.array(WorksheetWithSubmissionsSchema),
    page: z.number().int().min(1),
    limit: z.number().int().min(1).max(100),
    total: z.number().int().min(0),
  })
  .openapi("WorksheetList");

// JSON error body. Every 401 and 404 response uses this shape.
export const ErrorSchema = z
  .object({
    error: z.string().openapi({ example: "Worksheet not found" }),
  })
  .openapi("Error");

// Body of the worksheet move endpoint.
export const MoveWorksheetInputSchema = z
  .object({
    direction: z
      .enum(["up", "down"])
      .openapi({ example: "up" }),
  })
  .openapi("MoveWorksheetInput");

// Type of one worksheet row in a JSON response.
export type WorksheetJson = z.infer<typeof WorksheetSchema>;
