/**
 * Zod schemas for version 1 of the submissions API.
 * The answer body is a zod union: one variant per answer kind. A
 * handler rejects the variant that does not match the question type.
 */

import { z } from "@hono/zod-openapi";
import { QuestionTypeSchema } from "./question";
import {
  ProgressBadgeSchema,
  ProgressQuestionSchema,
  ProgressTallySchema,
} from "./progress";

// The answer text limit protects the D1 statement size: one bulk
// INSERT binds up to 10 answer texts. A longer answer fails with
// 400, not with a database error.
const MAX_ANSWER_TEXT_LENGTH = 2000;

// One text answer of an answer body.
export const AnswerInputSchema = z
  .object({
    slotId: z
      .string()
      .min(1)
      .openapi({ example: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d" }),
    answerText: z
      .string()
      .min(1)
      .max(MAX_ANSWER_TEXT_LENGTH)
      .openapi({ example: "Paris" }),
  })
  .openapi("AnswerInput");

// One selected option id in an answer body.
const OptionIdSchema = z
  .string()
  .min(1)
  .openapi({ example: "0f1e2d3c-4b5a-4968-8776-65d4e3f2c1b0" });

// Choice answer: the ids of the selected options.
export const OptionAnswerInputSchema = z
  .strictObject({
    optionIds: z.array(OptionIdSchema).min(1).openapi({ example: [] }),
  })
  .openapi("OptionAnswerInput");

// Text answer: one answer entry per answered slot.
export const TextAnswerInputSchema = z
  .strictObject({
    answers: z
      .array(AnswerInputSchema)
      .min(1)
      .openapi({ example: [{ answerText: "Paris" }] }),
  })
  .openapi("TextAnswerInput");

// Request body of the one-time answer endpoint. The handler checks
// the variant against the question type.
export const SaveAnswerInputSchema = z
  .union([OptionAnswerInputSchema, TextAnswerInputSchema])
  .openapi("SaveAnswerInput");

// Type of one parsed answer body.
export type SaveAnswerInput = z.infer<typeof SaveAnswerInputSchema>;

// Status of one submission header.
export const SubmissionStatusSchema = z.enum([
  "in_progress",
  "submitted",
  "graded",
]);

// Type of one status value.
export type SubmissionStatus = z.infer<typeof SubmissionStatusSchema>;

// One submission header in a JSON response.
export const SubmissionHeaderSchema = z
  .object({
    id: z
      .string()
      .openapi({ example: "d5e6f7a8-9b0c-4d1e-8f2a-3b4c5d6e7f80" }),
    worksheetId: z
      .string()
      .openapi({ example: "b3f9c2e0-8c11-7a2d-9e4f-1a2b3c4d5e6f" }),
    userId: z
      .string()
      .openapi({ example: "0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d" }),
    status: SubmissionStatusSchema.openapi({ example: "in_progress" }),
    createdAt: z.string().openapi({ format: "date-time" }),
    updatedAt: z.string().openapi({ format: "date-time" }),
    submittedAt: z.string().nullable().openapi({ format: "date-time" }),
    gradedAt: z.string().nullable().openapi({ format: "date-time" }),
  })
  .openapi("SubmissionHeader");

// One text answer row in the result view.
export const ViewAnswerSchema = z
  .object({
    slotId: z
      .string()
      .openapi({ example: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d" }),
    answerText: z.string().openapi({ example: "Paris" }),
    isSlotCorrect: z.boolean().nullable().openapi({ example: true }),
  })
  .openapi("ViewAnswer");

// One selected option row in the result view.
export const ViewSelectedOptionSchema = z
  .object({
    id: z
      .string()
      .openapi({ example: "0f1e2d3c-4b5a-4968-8776-65d4e3f2c1b0" }),
    label: z.string().openapi({ example: "4" }),
  })
  .openapi("ViewSelectedOption");

// One question row in the result view. The expected answers stay in
// the questions endpoints.
export const ViewQuestionSchema = z
  .object({
    questionId: z
      .string()
      .openapi({ example: "c4d5e6f7-8a9b-4c3d-2e1f-0a9b8c7d6e5f" }),
    position: z.number().int().min(1).openapi({ example: 1 }),
    questionType: QuestionTypeSchema.openapi({ example: "single_choice" }),
    promptText: z
      .string()
      .nullable()
      .openapi({ example: "Pick the even number" }),
    promptImageUrl: z.string().nullable().openapi({ example: null }),
    selectedOptionIds: z
      .array(z.string())
      .openapi({ example: ["0f1e2d3c-4b5a-4968-8776-65d4e3f2c1b0"] }),
    // A soft-deleted option stays while the submission selected it.
    selectedOptions: z.array(ViewSelectedOptionSchema),
    answers: z.array(ViewAnswerSchema),
    isCorrect: z.boolean().nullable().openapi({ example: true }),
  })
  .openapi("ViewQuestion");

// The result view of one submission. The view has one shape for the
// learner and the worksheet owner.
export const ResultViewSchema = z
  .object({
    id: z
      .string()
      .openapi({ example: "d5e6f7a8-9b0c-4d1e-8f2a-3b4c5d6e7f80" }),
    worksheetId: z
      .string()
      .openapi({ example: "b3f9c2e0-8c11-7a2d-9e4f-1a2b3c4d5e6f" }),
    userId: z
      .string()
      .openapi({ example: "0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d" }),
    status: SubmissionStatusSchema.openapi({ example: "graded" }),
    createdAt: z.string().openapi({ format: "date-time" }),
    updatedAt: z.string().openapi({ format: "date-time" }),
    submittedAt: z.string().nullable().openapi({ format: "date-time" }),
    gradedAt: z.string().nullable().openapi({ format: "date-time" }),
    // Counts at read time from the stored question rows.
    correctCount: z.number().int().min(0).openapi({ example: 4 }),
    questionCount: z.number().int().min(0).openapi({ example: 5 }),
    questions: z.array(ViewQuestionSchema),
  })
  .openapi("ResultView");

// One submission row of the list response. The header grows by the
// submitter name.
export const SubmissionListRowSchema = SubmissionHeaderSchema.extend({
  submitterName: z.string().openapi({ example: "Learner Amy" }),
}).openapi("SubmissionListRow");

// Query parameters of the submissions list endpoint. It shares no
// schema with the worksheet list, because the worksheet-only order
// and filter values do not apply to submissions.
export const SubmissionListQuerySchema = z.object({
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
    .openapi({ example: "desc", description: "Sort order by creation date." }),
});

// Body of the submissions list response.
export const SubmissionListSchema = z
  .object({
    submissions: z.array(SubmissionListRowSchema),
    page: z.number().int().min(1),
    limit: z.number().int().min(1).max(100),
    total: z.number().int().min(0),
  })
  .openapi("SubmissionList");

// Body of the one-time answer response.
export const AnswerResponseSchema = z
  .object({
    question: ProgressQuestionSchema,
    progress: ProgressTallySchema,
    earnedBadges: z.array(ProgressBadgeSchema),
    // The award this answer created. Null on earlier answers.
    award: ProgressBadgeSchema.nullable().openapi({
      description: "The badge award created by this answer request.",
    }),
  })
  .openapi("AnswerResponse");

// Path parameter for one question inside a submission.
export const SubmissionQuestionIdParamsSchema = z.object({
  questionId: z
    .string()
    .openapi({ example: "c4d5e6f7-8a9b-4c3d-2e1f-0a9b8c7d6e5f" }),
});

// Type of one submission header in a JSON response.
export type SubmissionHeaderJson = z.infer<typeof SubmissionHeaderSchema>;

// Type of one answer row in the result view.
export type ViewAnswerJson = z.infer<typeof ViewAnswerSchema>;

// Type of one question row in the result view.
export type ViewQuestionJson = z.infer<typeof ViewQuestionSchema>;

// Type of the result view response.
export type ResultViewJson = z.infer<typeof ResultViewSchema>;

// Type of the one-time answer response body.
export type AnswerResponseJson = z.infer<typeof AnswerResponseSchema>;
