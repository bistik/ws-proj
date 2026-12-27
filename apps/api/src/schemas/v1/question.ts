/**
 * Zod schemas for version 1 of the questions API.
 *
 * The zod-openapi routes validate the request bodies with these
 * schemas before the handler runs. A failed validation answers with
 * 400. The response schemas describe the output in the generated
 * OpenAPI document.
 *
 * Choice questions (single_choice, multiple_choice) require options.
 * short_text requires exactly one answer slot. multi_text requires at
 * least one answer slot. A single_choice question requires exactly one
 * correct option. A multiple_choice question requires at least one
 * correct option.
 *
 * The create endpoint writes the options and the answer slots with
 * bulk INSERT statements. D1 allows at most 100 bound parameters per
 * statement. One option binds 5 parameters, so options are limited to
 * 20 rows. One answer slot binds 7 parameters, so the insert splits
 * the slots into chunks. Both arrays are limited to 20 rows. A larger
 * request answers with 400.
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

// Input format of one answer slot.
export const AnswerFormatSchema = z.enum(["text", "number"]);

// Semantic width of one answer slot input field.
export const FieldSizeSchema = z.enum(["small", "medium", "large"]);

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
  answerFormat: AnswerFormatSchema.optional(),
  fieldSize: FieldSizeSchema.optional(),
});

// Request body of the create endpoint.
export const CreateQuestionInputSchema = z
  .object({
    position: z
      .number()
      .int()
      .min(1)
      .optional()
      .openapi({
        example: 1,
        description:
          "Insert position. When omitted, the API assigns the largest " +
          "active position of the worksheet plus 1.",
      }),
    questionType: QuestionTypeSchema.openapi({ example: "short_text" }),
    promptText: z
      .string()
      .nullable()
      .optional()
      .openapi({ example: "What is 2 + 2?" }),
    promptImageUrl: z.string().nullable().optional(),
    // max 20: one bulk INSERT binds 5 parameters per row, and D1 allows
    // at most 100 bound parameters per statement.
    options: z.array(QuestionOptionInputSchema).max(20).optional(),
    // max 20: the insert splits the slots into chunks to stay within the
    // D1 bound-parameter limit per statement.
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

    if (value.questionType === "short_text") {
      if (!value.answerSlots || value.answerSlots.length !== 1) {
        ctx.addIssue({
          code: "custom",
          path: ["answerSlots"],
          message: "short_text questions require exactly one answer slot.",
        });
      }
      return;
    }

    if (!value.answerSlots || value.answerSlots.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["answerSlots"],
        message: "multi_text questions require at least one answer slot.",
      });
    }
  })
  .openapi("CreateQuestionInput");

// Type of one parsed create request body.
export type CreateQuestionInput = z.infer<typeof CreateQuestionInputSchema>;

// One answer slot in an update request body. The rules are the same
// as in the create endpoint.
export const UpdateAnswerSlotInputSchema = QuestionAnswerSlotInputSchema;

// One option in an update request body. The label rule is the same as
// in the create endpoint. The body keys the option rows by id, so the
// id is required. The row keeps its position.
export const UpdateQuestionOptionInputSchema = z.object({
  id: z.string().openapi({
    example: "0f1e2d3c-4b5a-4968-8776-65d4e3f2c1b0",
    description: "Id of the option row. It must be an option of the question.",
  }),
  label: z.string().min(1).openapi({ example: "Option A" }),
  isCorrect: z.boolean(),
});

// Request body of the add option endpoint. The position is assignable
// by the server only.
export const AddQuestionOptionInputSchema = z
  .object({
    label: z.string().min(1).openapi({ example: "Option C" }),
    isCorrect: z.boolean().openapi({ example: false }),
  })
  .openapi("AddQuestionOptionInput");

// Request body of the update endpoint. Every field is optional. The
// answer slots of a text question are replaceable as a whole: the body
// must list every active slot, keyed by slot_index. The options of a
// choice question are updatable in place, and newOptions and
// removedOptionIds change the active option set in the same atomic
// update. When options is present, it must list every active option
// that is not removed, keyed by id.
export const UpdateQuestionInputSchema = z
  .object({
    position: z.number().int().min(1).optional().openapi({ example: 2 }),
    promptText: z.string().nullable().optional(),
    promptImageUrl: z.string().nullable().optional(),
    // max 20: the cap mirrors the create endpoint. short_text requires
    // exactly one slot, multi_text requires at least one. Each slot
    // UPDATE binds 4 parameters, so D1 does not constrain the length.
    answerSlots: z.array(UpdateAnswerSlotInputSchema).max(20).optional(),
    // max 20: the cap mirrors the create endpoint. Each option UPDATE
    // is a separate statement that binds 4 parameters, so the D1
    // bound-parameter limit per statement does not constrain the length.
    options: z.array(UpdateQuestionOptionInputSchema).max(20).optional(),
    // New options inserted in the same update batch, after the active
    // option positions.
    newOptions: z.array(AddQuestionOptionInputSchema).max(20).optional(),
    // Active option ids soft-deleted in the same update batch.
    removedOptionIds: z.array(z.string().min(1)).max(20).optional(),
  })
  .openapi("UpdateQuestionInput");

// Type of one parsed update request body.
export type UpdateQuestionInput = z.infer<typeof UpdateQuestionInputSchema>;

// Request body of the move question endpoint.
export const MoveQuestionInputSchema = z
  .object({
    direction: z.enum(["up", "down"]).openapi({ example: "down" }),
  })
  .openapi("MoveQuestionInput");

// Type of one parsed move request body.
export type MoveQuestionInput = z.infer<typeof MoveQuestionInputSchema>;

// Request body of the remix question endpoint.
export const RemixQuestionInputSchema = z
  .object({
    difficulty: z
      .enum(["easier", "same", "harder"])
      .default("same")
      .openapi({ example: "same" }),
    change: z
      .enum(["wording", "values", "context", "all"])
      .default("all")
      .openapi({ example: "all" }),
    instruction: z.string().max(200).optional().openapi({
      example: "Use larger numbers.",
      description: "Optional extra instruction. It is untrusted data.",
    }),
  })
  .strict()
  .openapi("RemixQuestionInput");

// Type of one parsed remix request body.
export type RemixQuestionInput = z.infer<typeof RemixQuestionInputSchema>;

// Path parameter for the worksheet of a question.
export const WorksheetIdParamsSchema = z.object({
  worksheetId: z
    .string()
    .openapi({ example: "b3f9c2e0-8c11-7a2d-9e4f-1a2b3c4d5e6f" }),
});

// Path parameter for one question.
export const QuestionIdParamsSchema = z.object({
  id: z
    .string()
    .openapi({ example: "c4d5e6f7-8a9b-4c3d-2e1f-0a9b8c7d6e5f" }),
});

// Path parameter for one question option.
export const OptionIdParamsSchema = z.object({
  optionId: z
    .string()
    .openapi({ example: "0f1e2d3c-4b5a-4968-8776-65d4e3f2c1b0" }),
});

// One option in a JSON response. isCorrect appears in the owner view
// only. The student view omits the field.
export const QuestionOptionSchema = z
  .object({
    id: z.string().openapi({ example: "0f1e2d3c-4b5a-4968-8776-65d4e3f2c1b0" }),
    label: z.string().openapi({ example: "Option A" }),
    position: z.number().int().min(1).openapi({ example: 1 }),
    isCorrect: z
      .boolean()
      .optional()
      .openapi({
        example: true,
        description: "Owner view only. The student view omits this field.",
      }),
  })
  .openapi("QuestionOption");

// One answer slot in a JSON response. expectedAnswer appears in the
// owner view only. The student view omits the field.
export const QuestionAnswerSlotSchema = z
  .object({
    id: z.string().openapi({ example: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d" }),
    slotIndex: z.number().int().min(1).openapi({ example: 1 }),
    slotLabel: z.string().nullable().openapi({ example: "Answer" }),
    expectedAnswer: z
      .string()
      .nullable()
      .optional()
      .openapi({
        example: "4",
        description: "Owner view only. The student view omits this field.",
      }),
    answerFormat: AnswerFormatSchema.openapi({ example: "text" }),
    fieldSize: FieldSizeSchema.openapi({ example: "medium" }),
  })
  .openapi("QuestionAnswerSlot");

// One question in a JSON response. deleted_at is internal. It is not
// here. The owner view contains the answers of the options and the
// answer slots. The student view omits them.
export const QuestionSchema = z
  .object({
    id: z.string().openapi({ example: "c4d5e6f7-8a9b-4c3d-2e1f-0a9b8c7d6e5f" }),
    worksheetId: z
      .string()
      .openapi({ example: "b3f9c2e0-8c11-7a2d-9e4f-1a2b3c4d5e6f" }),
    position: z.number().int().min(1).openapi({ example: 1 }),
    questionType: QuestionTypeSchema.openapi({ example: "short_text" }),
    promptText: z.string().nullable().openapi({ example: "What is 2 + 2?" }),
    promptImageUrl: z.string().nullable().openapi({ example: null }),
    createdAt: z.string().openapi({ format: "date-time" }),
    updatedAt: z.string().openapi({ format: "date-time" }),
    options: z.array(QuestionOptionSchema),
    answerSlots: z.array(QuestionAnswerSlotSchema),
  })
  .openapi("Question");

// Body of the list response. The list returns all questions of one
// worksheet, without pagination.
export const QuestionListSchema = z
  .object({
    questions: z.array(QuestionSchema),
  })
  .openapi("QuestionList");

// Type of one question in a JSON response.
export type QuestionJson = z.infer<typeof QuestionSchema>;

