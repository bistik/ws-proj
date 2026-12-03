/**
 * Zod schemas for version 1 of the questions API.
 *
 * The routes parse the request bodies with these schemas in the handler.
 * A failed parse answers with 400.
 *
 * Choice questions (single_choice, multiple_choice) require options.
 * Text questions (short_text, multi_text) require answer slots. A
 * single_choice question requires exactly one correct option. A
 * multiple_choice question requires at least one correct option.
 *
 * The create endpoint writes the options and the answer slots in one
 * bulk INSERT per table. D1 allows at most 100 bound parameters per
 * statement. One option or answer slot binds 5 parameters, so both
 * arrays are limited to 20 rows. A larger request answers with 400.
 * Without the limit, D1 would fail the insert with "too many SQL
 * variables" and the client would get a 500.
 */

import { z } from "@hono/zod-openapi";

// Allowed question types.
export const QuestionTypeSchema = z.enum([
  "short_text",
  "multi_text",
  "single_choice",
  "multiple_choice",
]);

// Type of one question type value.
export type QuestionType = z.infer<typeof QuestionTypeSchema>;

// One option in a create request body.
export const QuestionOptionInputSchema = z.object({
  label: z.string().min(1),
  position: z.number().int().min(1),
  isCorrect: z.boolean(),
});

// One answer slot in a create request body.
export const QuestionAnswerSlotInputSchema = z.object({
  slotIndex: z.number().int().min(1),
  slotLabel: z.string().nullable().optional(),
  expectedAnswer: z.string().nullable().optional(),
});

// Request body of the create endpoint.
export const CreateQuestionInputSchema = z
  .object({
    position: z.number().int().min(1),
    questionType: QuestionTypeSchema,
    promptText: z.string().nullable().optional(),
    promptImageUrl: z.string().nullable().optional(),
    points: z.number().int().min(0),
    // max 20: one bulk INSERT binds 5 parameters per row, and D1 allows
    // at most 100 bound parameters per statement.
    options: z.array(QuestionOptionInputSchema).max(20).optional(),
    answerSlots: z.array(QuestionAnswerSlotInputSchema).max(20).optional(),
  })
  .superRefine((value, ctx) => {
    const isChoice =
      value.questionType === "single_choice" ||
      value.questionType === "multiple_choice";

    if (isChoice) {
      if (!value.options || value.options.length === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["options"],
          message: "Choice questions require at least one option.",
        });
        return;
      }
      const correctCount = value.options.filter(
        (option) => option.isCorrect,
      ).length;
      if (value.questionType === "single_choice" && correctCount !== 1) {
        ctx.addIssue({
          code: "custom",
          path: ["options"],
          message: "single_choice questions require exactly one correct option.",
        });
      }
      if (value.questionType === "multiple_choice" && correctCount < 1) {
        ctx.addIssue({
          code: "custom",
          path: ["options"],
          message:
            "multiple_choice questions require at least one correct option.",
        });
      }
      return;
    }

    if (!value.answerSlots || value.answerSlots.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["answerSlots"],
        message: "Text questions require at least one answer slot.",
      });
    }
  });

// Type of one parsed create request body.
export type CreateQuestionInput = z.infer<typeof CreateQuestionInputSchema>;

// Request body of the update endpoint. Every field is optional. Options
// and answer slots are not updatable.
export const UpdateQuestionInputSchema = z.object({
  position: z.number().int().min(1).optional(),
  promptText: z.string().nullable().optional(),
  promptImageUrl: z.string().nullable().optional(),
  points: z.number().int().min(0).optional(),
});

// Type of one parsed update request body.
export type UpdateQuestionInput = z.infer<typeof UpdateQuestionInputSchema>;
