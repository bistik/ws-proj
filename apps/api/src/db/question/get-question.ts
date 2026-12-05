/**
 * SELECT queries for the question tables.
 *
 * Soft-deleted questions (deleted_at is set) are never returned. The
 * queries never filter by worksheet owner. The routes decide which view
 * to build: the owner view with the answers or the student view without.
 */

import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../db";
import {
  questionAnswerSlots,
  questionOptions,
  questionSubmissions,
  questions,
} from "../schema";

// One row of the questions table.
export type QuestionRow = typeof questions.$inferSelect;

// One row of the question_options table.
export type QuestionOptionRow = typeof questionOptions.$inferSelect;

// One row of the question_answer_slots table.
export type QuestionAnswerSlotRow = typeof questionAnswerSlots.$inferSelect;

// Count the active questions of one worksheet.
export async function countActiveQuestions(
  db: Db,
  worksheetId: string,
): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(questions)
    .where(
      and(eq(questions.worksheetId, worksheetId), isNull(questions.deletedAt)),
    );
  return Number(row?.count ?? 0);
}

// Return the largest active position of one worksheet. An empty
// worksheet returns 0.
export async function findMaxActivePosition(
  db: Db,
  worksheetId: string,
): Promise<number> {
  const [row] = await db
    .select({ max: sql<number>`coalesce(max(position), 0)` })
    .from(questions)
    .where(
      and(eq(questions.worksheetId, worksheetId), isNull(questions.deletedAt)),
    );
  return Number(row?.max ?? 0);
}

// Count the submissions of one question. The points lock uses the
// count: the points of a question with at least one submission are
// read-only.
export async function countQuestionSubmissions(
  db: Db,
  questionId: string,
): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(questionSubmissions)
    .where(eq(questionSubmissions.questionId, questionId));
  return Number(row?.count ?? 0);
}

// Load one active question by id inside one worksheet. Return undefined
// when it does not exist, is soft-deleted, or belongs to another worksheet.
export async function findActiveQuestion(
  db: Db,
  worksheetId: string,
  id: string,
): Promise<QuestionRow | undefined> {
  const [row] = await db
    .select()
    .from(questions)
    .where(
      and(
        eq(questions.id, id),
        eq(questions.worksheetId, worksheetId),
        isNull(questions.deletedAt),
      ),
    )
    .limit(1);
  return row;
}

// List all active questions of one worksheet, ordered by position.
// position is not unique. rowid keeps the insertion order of rows that
// share the same position.
export async function listActiveQuestions(
  db: Db,
  worksheetId: string,
): Promise<QuestionRow[]> {
  return db
    .select()
    .from(questions)
    .where(
      and(eq(questions.worksheetId, worksheetId), isNull(questions.deletedAt)),
    )
    .orderBy(asc(questions.position), sql`rowid asc`);
}

// List the options of one question, ordered by position.
export async function listQuestionOptions(
  db: Db,
  questionId: string,
): Promise<QuestionOptionRow[]> {
  return db
    .select()
    .from(questionOptions)
    .where(eq(questionOptions.questionId, questionId))
    .orderBy(asc(questionOptions.position), sql`rowid asc`);
}

// List the answer slots of one question, ordered by slot index.
export async function listQuestionAnswerSlots(
  db: Db,
  questionId: string,
): Promise<QuestionAnswerSlotRow[]> {
  return db
    .select()
    .from(questionAnswerSlots)
    .where(eq(questionAnswerSlots.questionId, questionId))
    .orderBy(asc(questionAnswerSlots.slotIndex), sql`rowid asc`);
}
