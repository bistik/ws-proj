/**
 * INSERT and UPDATE queries for the question tables.
 *
 * The UPDATE queries filter by worksheet and by deleted_at inside the
 * SQL statement. They return undefined when the row is missing or
 * soft-deleted. The routes check the worksheet owner before they call
 * these functions.
 *
 * Options and answer slots have no own endpoints. They are written only
 * at question creation. The rows are immutable.
 */

import { and, eq, isNull } from "drizzle-orm";
import { questionAnswerSlots, questionOptions, questions } from "../schema";
import type { Db, QuestionRow } from "./get-question";

export type InsertOptionInput = {
  id: string;
  label: string;
  position: number;
  isCorrect: boolean;
};

export type InsertAnswerSlotInput = {
  id: string;
  slotIndex: number;
  slotLabel: string | null;
  expectedAnswer: string | null;
};

export type InsertQuestionInput = {
  id: string;
  worksheetId: string;
  position: number;
  questionType: string;
  promptText: string | null;
  promptImageUrl: string | null;
  points: number;
  options: InsertOptionInput[];
  answerSlots: InsertAnswerSlotInput[];
};

// Insert one question with its options and answer slots. Return the
// stored question row.
export async function insertQuestion(
  db: Db,
  input: InsertQuestionInput,
): Promise<QuestionRow> {
  const [row] = await db
    .insert(questions)
    .values({
      id: input.id,
      worksheetId: input.worksheetId,
      position: input.position,
      questionType: input.questionType,
      promptText: input.promptText,
      promptImageUrl: input.promptImageUrl,
      points: input.points,
    })
    .returning();

  if (input.options.length > 0) {
    await db.insert(questionOptions).values(
      input.options.map((option) => ({
        questionId: input.id,
        ...option,
      })),
    );
  }

  if (input.answerSlots.length > 0) {
    await db.insert(questionAnswerSlots).values(
      input.answerSlots.map((slot) => ({
        questionId: input.id,
        ...slot,
      })),
    );
  }

  return row;
}

export type UpdateQuestionInput = {
  id: string;
  worksheetId: string;
  position?: number;
  promptText?: string | null;
  promptImageUrl?: string | null;
  points?: number;
};

// Update one active question inside one worksheet. Only the scalar
// fields change. Options and answer slots stay unchanged.
export async function updateQuestion(
  db: Db,
  input: UpdateQuestionInput,
): Promise<QuestionRow | undefined> {
  const patch: Partial<typeof questions.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (input.position !== undefined) {
    patch.position = input.position;
  }
  if (input.promptText !== undefined) {
    patch.promptText = input.promptText;
  }
  if (input.promptImageUrl !== undefined) {
    patch.promptImageUrl = input.promptImageUrl;
  }
  if (input.points !== undefined) {
    patch.points = input.points;
  }

  const [row] = await db
    .update(questions)
    .set(patch)
    .where(
      and(
        eq(questions.id, input.id),
        eq(questions.worksheetId, input.worksheetId),
        isNull(questions.deletedAt),
      ),
    )
    .returning();
  return row;
}

export type SoftDeleteQuestionInput = {
  id: string;
  worksheetId: string;
};

// Soft delete one active question inside one worksheet. The row stays
// in the database. deleted_at is set, so it disappears from all queries.
export async function softDeleteQuestion(
  db: Db,
  input: SoftDeleteQuestionInput,
): Promise<QuestionRow | undefined> {
  const [row] = await db
    .update(questions)
    .set({ deletedAt: new Date() })
    .where(
      and(
        eq(questions.id, input.id),
        eq(questions.worksheetId, input.worksheetId),
        isNull(questions.deletedAt),
      ),
    )
    .returning();
  return row;
}
