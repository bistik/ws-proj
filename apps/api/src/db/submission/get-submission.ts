/**
 * SELECT queries for the submission tables.
 * The queries never check the worksheet owner. The routes decide who
 * may read a row.
 */

import { and, asc, desc, eq, isNull, or, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";
import type { Db } from "../db";
import {
  badge,
  badgeEarning,
  question,
  questionAnswerSlot,
  questionOption,
  questionSubmissionAnswer,
  questionSubmissionOption,
  questionSubmission,
  user,
  worksheetSubmission,
} from "../schema";
import type { QuestionRow } from "../question/get-question";

// One row of the worksheet_submission table.
export type WorksheetSubmissionRow = typeof worksheetSubmission.$inferSelect;

// Match one column against one list of ids. One JSON parameter avoids
// the 100 bound parameter limit of D1 for long lists.
function inJsonList(column: SQLWrapper, ids: string[]) {
  return sql`${column} in (select value from json_each(${JSON.stringify(ids)}))`;
}

// One row of the question_submission table.
export type QuestionSubmissionRow =
  typeof questionSubmission.$inferSelect;

// One selected option row of one question submission.
export type SubmissionOptionRow = {
  questionSubmissionId: string;
  questionOptionId: string;
  label: string;
};

// One text answer row of one question submission.
export type SubmissionAnswerRow = {
  questionSubmissionId: string;
  questionAnswerSlotId: string;
  answerText: string;
  isSlotCorrect: boolean | null;
};

// One option row of the learner progress view.
export type ProgressOptionRow = {
  questionId: string;
  id: string;
  label: string;
  position: number;
  isCorrect: boolean;
};

// One answer slot row of the learner progress view.
export type ProgressSlotRow = {
  questionId: string;
  id: string;
  slotIndex: number;
  slotLabel: string | null;
  expectedAnswer: string | null;
  answerFormat: string;
  fieldSize: string;
};

// One earned badge row of one worksheet submission.
export type ProgressBadgeRow = {
  id: string;
  badgeId: string;
  title: string;
  url: string;
  earnedAt: Date;
};

// Load one submission header by id.
export async function findSubmissionById(
  db: Db,
  id: string,
): Promise<WorksheetSubmissionRow | undefined> {
  const [row] = await db
    .select()
    .from(worksheetSubmission)
    .where(eq(worksheetSubmission.id, id))
    .limit(1);
  return row;
}

// Load one question submission by the pair (submission id, question id).
export async function findQuestionSubmissionByPair(
  db: Db,
  submissionId: string,
  questionId: string,
): Promise<QuestionSubmissionRow | undefined> {
  const [row] = await db
    .select()
    .from(questionSubmission)
    .where(
      and(
        eq(questionSubmission.worksheetSubmissionId, submissionId),
        eq(questionSubmission.questionId, questionId),
      ),
    )
    .limit(1);
  return row;
}

// Load one submission header by the pair (worksheet id, user id).
export async function findSubmissionByPair(
  db: Db,
  worksheetId: string,
  userId: string,
): Promise<WorksheetSubmissionRow | undefined> {
  const [row] = await db
    .select()
    .from(worksheetSubmission)
    .where(
      and(
        eq(worksheetSubmission.worksheetId, worksheetId),
        eq(worksheetSubmission.userId, userId),
      ),
    )
    .limit(1);
  return row;
}

// List all question submissions of one header.
export async function listQuestionSubmissions(
  db: Db,
  submissionId: string,
): Promise<QuestionSubmissionRow[]> {
  return db
    .select()
    .from(questionSubmission)
    .where(eq(questionSubmission.worksheetSubmissionId, submissionId));
}

export type ListSubmissionsOptions = {
  // Limit the rows to one learner. The worksheet owner sends no value.
  forUserId?: string;
  page: number;
  limit: number;
  order: "asc" | "desc";
};

// One submission row plus the submitter name, read through the join
// with the user table.
export type SubmissionWithNameRow = {
  submission: WorksheetSubmissionRow;
  submitterName: string;
};

// List one page of submissions of one worksheet. Also count all of
// them. The order sorts by created_at, with rowid as the tiebreaker.
export async function listSubmissionsByWorksheet(
  db: Db,
  worksheetId: string,
  options: ListSubmissionsOptions,
): Promise<{ rows: SubmissionWithNameRow[]; total: number }> {
  const scope =
    options.forUserId === undefined
      ? eq(worksheetSubmission.worksheetId, worksheetId)
      : and(
          eq(worksheetSubmission.worksheetId, worksheetId),
          eq(worksheetSubmission.userId, options.forUserId),
        );

  // created_at has second precision. The submission rowid breaks the
  // tie of one second. The column is named because the join adds a
  // second rowid source.
  const orderBy =
    options.order === "asc"
      ? [
          asc(worksheetSubmission.createdAt),
          sql`worksheet_submission.rowid asc`,
        ]
      : [
          desc(worksheetSubmission.createdAt),
          sql`worksheet_submission.rowid desc`,
        ];

  const [rows, [countRow]] = await Promise.all([
    db
      .select({
        submission: worksheetSubmission,
        submitterName: user.name,
      })
      .from(worksheetSubmission)
      .innerJoin(user, eq(worksheetSubmission.userId, user.id))
      .where(scope)
      .orderBy(...orderBy)
      .limit(options.limit)
      .offset((options.page - 1) * options.limit),
    db
      .select({ count: sql<number>`count(*)` })
      .from(worksheetSubmission)
      .where(scope),
  ]);

  return { rows, total: Number(countRow?.count ?? 0) };
}

// List the selected option rows of the given question submissions,
// ordered by the option position.
export async function listSubmissionOptionRows(
  db: Db,
  submissionIds: string[],
): Promise<SubmissionOptionRow[]> {
  if (submissionIds.length === 0) {
    return [];
  }
  return db
    .select({
      questionSubmissionId: questionSubmissionOption.questionSubmissionId,
      questionOptionId: questionSubmissionOption.questionOptionId,
      label: questionOption.label,
    })
    .from(questionSubmissionOption)
    .innerJoin(
      questionOption,
      eq(questionSubmissionOption.questionOptionId, questionOption.id),
    )
    .where(
      inJsonList(questionSubmissionOption.questionSubmissionId, submissionIds),
    )
    .orderBy(asc(questionOption.position), sql`question_option.rowid asc`);
}

// List the answer rows of the given question submissions, ordered by
// the slot index.
export async function listSubmissionAnswerRows(
  db: Db,
  submissionIds: string[],
): Promise<SubmissionAnswerRow[]> {
  if (submissionIds.length === 0) {
    return [];
  }
  return db
    .select({
      questionSubmissionId: questionSubmissionAnswer.questionSubmissionId,
      questionAnswerSlotId: questionSubmissionAnswer.questionAnswerSlotId,
      answerText: questionSubmissionAnswer.answerText,
      isSlotCorrect: questionSubmissionAnswer.isSlotCorrect,
    })
    .from(questionSubmissionAnswer)
    .innerJoin(
      questionAnswerSlot,
      eq(
        questionSubmissionAnswer.questionAnswerSlotId,
        questionAnswerSlot.id,
      ),
    )
    .where(
      inJsonList(questionSubmissionAnswer.questionSubmissionId, submissionIds),
    )
    .orderBy(
      asc(questionAnswerSlot.slotIndex),
      sql`question_answer_slot.rowid asc`,
    );
}

// List the questions of the result view: the active questions plus
// the given question ids. A soft-deleted question appears when it
// holds submission rows.
export async function listViewQuestions(
  db: Db,
  worksheetId: string,
  questionIds: string[],
): Promise<QuestionRow[]> {
  const scope = eq(question.worksheetId, worksheetId);
  const where =
    questionIds.length === 0
      ? and(scope, isNull(question.deletedAt))
      : and(
          scope,
          or(isNull(question.deletedAt), inJsonList(question.id, questionIds)),
        );
  return db
    .select()
    .from(question)
    .where(where)
    .orderBy(asc(question.position), sql`rowid asc`);
}

// List the active options of many questions for the progress view,
// plus a soft-deleted option when the learner selected it. Ordered by
// position and rowid.
export async function listProgressOptions(
  db: Db,
  questionIds: string[],
  selectedOptionIds: string[] = [],
): Promise<ProgressOptionRow[]> {
  if (questionIds.length === 0) {
    return [];
  }
  const scope = inJsonList(questionOption.questionId, questionIds);
  const where =
    selectedOptionIds.length === 0
      ? and(scope, isNull(questionOption.deletedAt))
      : and(
          scope,
          or(
            isNull(questionOption.deletedAt),
            inJsonList(questionOption.id, selectedOptionIds),
          ),
        );
  return db
    .select({
      questionId: questionOption.questionId,
      id: questionOption.id,
      label: questionOption.label,
      position: questionOption.position,
      isCorrect: questionOption.isCorrect,
    })
    .from(questionOption)
    .where(where)
    .orderBy(asc(questionOption.position), sql`question_option.rowid asc`);
}

// List the answer slots of many questions for the progress view,
// ordered by slot index and rowid.
export async function listProgressSlots(
  db: Db,
  questionIds: string[],
): Promise<ProgressSlotRow[]> {
  if (questionIds.length === 0) {
    return [];
  }
  return db
    .select({
      questionId: questionAnswerSlot.questionId,
      id: questionAnswerSlot.id,
      slotIndex: questionAnswerSlot.slotIndex,
      slotLabel: questionAnswerSlot.slotLabel,
      expectedAnswer: questionAnswerSlot.expectedAnswer,
      answerFormat: questionAnswerSlot.answerFormat,
      fieldSize: questionAnswerSlot.fieldSize,
    })
    .from(questionAnswerSlot)
    .where(inJsonList(questionAnswerSlot.questionId, questionIds))
    .orderBy(
      asc(questionAnswerSlot.slotIndex),
      sql`question_answer_slot.rowid asc`,
    );
}

// List the earned badges of one learner submission. A soft-deleted
// badge stays, because the learner earned it.
export async function listSubmissionEarnedBadges(
  db: Db,
  userId: string,
  worksheetSubmissionId: string,
): Promise<ProgressBadgeRow[]> {
  return db
    .select({
      id: badgeEarning.id,
      badgeId: badgeEarning.badgeId,
      title: badge.title,
      url: badge.url,
      earnedAt: badgeEarning.earnedAt,
    })
    .from(badgeEarning)
    .innerJoin(badge, eq(badge.id, badgeEarning.badgeId))
    .where(
      and(
        eq(badgeEarning.userId, userId),
        eq(badgeEarning.worksheetSubmissionId, worksheetSubmissionId),
      ),
    )
    .orderBy(asc(badgeEarning.earnedAt), asc(badgeEarning.id));
}
