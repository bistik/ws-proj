/**
 * SELECT queries for the question tables.
 *
 * Soft-deleted questions (deleted_at is set) are never returned. The
 * queries never filter by worksheet owner. The routes decide which view
 * to build: the owner view with the answers or the student view without.
 */

import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../db";
import {
  question,
  questionAnswerSlot,
  questionOption,
} from "../schema";

// One row of the question table.
export type QuestionRow = typeof question.$inferSelect;

// One row of the question_option table.
export type QuestionOptionRow = typeof questionOption.$inferSelect;

// One row of the question_answer_slot table.
export type QuestionAnswerSlotRow = typeof questionAnswerSlot.$inferSelect;

// Count the active questions of one worksheet.
export async function countActiveQuestions(
  db: Db,
  worksheetId: string,
): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(question)
    .where(
      and(eq(question.worksheetId, worksheetId), isNull(question.deletedAt)),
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
    .from(question)
    .where(
      and(eq(question.worksheetId, worksheetId), isNull(question.deletedAt)),
    );
  return Number(row?.max ?? 0);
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
    .from(question)
    .where(
      and(
        eq(question.id, id),
        eq(question.worksheetId, worksheetId),
        isNull(question.deletedAt),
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
    .from(question)
    .where(
      and(eq(question.worksheetId, worksheetId), isNull(question.deletedAt)),
    )
    .orderBy(asc(question.position), sql`rowid asc`);
}

// List the active options of one question, ordered by position.
export async function listQuestionOptions(
  db: Db,
  questionId: string,
): Promise<QuestionOptionRow[]> {
  return db
    .select()
    .from(questionOption)
    .where(
      and(
        eq(questionOption.questionId, questionId),
        isNull(questionOption.deletedAt),
      ),
    )
    .orderBy(asc(questionOption.position), sql`rowid asc`);
}

// Return the largest active option position of one question. A
// question without active options returns 0.
export async function findMaxActiveOptionPosition(
  db: Db,
  questionId: string,
): Promise<number> {
  const [row] = await db
    .select({ max: sql<number>`coalesce(max(position), 0)` })
    .from(questionOption)
    .where(
      and(
        eq(questionOption.questionId, questionId),
        isNull(questionOption.deletedAt),
      ),
    );
  return Number(row?.max ?? 0);
}

// List the answer slots of one question, ordered by slot index.
export async function listQuestionAnswerSlots(
  db: Db,
  questionId: string,
): Promise<QuestionAnswerSlotRow[]> {
  return db
    .select()
    .from(questionAnswerSlot)
    .where(eq(questionAnswerSlot.questionId, questionId))
    .orderBy(asc(questionAnswerSlot.slotIndex), sql`rowid asc`);
}

// List the active options of many questions with one query. Each group
// stays ordered by position, with insertion order as the tiebreaker.
export async function listActiveOptionsByQuestionIds(
  db: Db,
  questionIds: string[],
): Promise<QuestionOptionRow[]> {
  if (questionIds.length === 0) {
    return [];
  }
  return db
    .select()
    .from(questionOption)
    .where(
      and(
        inArray(questionOption.questionId, questionIds),
        isNull(questionOption.deletedAt),
      ),
    )
    .orderBy(
      asc(questionOption.questionId),
      asc(questionOption.position),
      sql`rowid asc`,
    );
}

// List the answer slots of many questions with one query. Each group
// stays ordered by slot index, with insertion order as the tiebreaker.
export async function listAnswerSlotsByQuestionIds(
  db: Db,
  questionIds: string[],
): Promise<QuestionAnswerSlotRow[]> {
  if (questionIds.length === 0) {
    return [];
  }
  return db
    .select()
    .from(questionAnswerSlot)
    .where(inArray(questionAnswerSlot.questionId, questionIds))
    .orderBy(
      asc(questionAnswerSlot.questionId),
      asc(questionAnswerSlot.slotIndex),
      sql`rowid asc`,
    );
}
