/**
 * SELECT queries for the submission tables.
 * The queries never check the worksheet owner. The routes decide who
 * may read a row.
 */

import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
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

// One row of the question_submission table.
export type QuestionSubmissionRow =
  typeof questionSubmission.$inferSelect;

// One selected option row of one question submission.
export type SubmissionOptionRow = {
  questionSubmissionId: string;
  questionOptionId: string;
};

// One text answer row of one question submission.
export type SubmissionAnswerRow = {
  questionSubmissionId: string;
  questionAnswerSlotId: string;
  answerText: string;
  isSlotCorrect: boolean | null;
};

// One option row of many questions, for validation and grading.
export type QuestionOptionGradeRow = {
  questionId: string;
  optionId: string;
  isCorrect: boolean;
};

// One answer slot row of many questions, for validation and grading.
export type QuestionSlotGradeRow = {
  questionId: string;
  slotId: string;
  expectedAnswer: string | null;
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
    })
    .from(questionSubmissionOption)
    .innerJoin(
      questionOption,
      eq(questionSubmissionOption.questionOptionId, questionOption.id),
    )
    .where(
      inArray(questionSubmissionOption.questionSubmissionId, submissionIds),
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
      inArray(questionSubmissionAnswer.questionSubmissionId, submissionIds),
    )
    .orderBy(
      asc(questionAnswerSlot.slotIndex),
      sql`question_answer_slot.rowid asc`,
    );
}

// List the options of many questions, ordered by position.
export async function listOptionsOfQuestions(
  db: Db,
  questionIds: string[],
): Promise<QuestionOptionGradeRow[]> {
  if (questionIds.length === 0) {
    return [];
  }
  return db
    .select({
      questionId: questionOption.questionId,
      optionId: questionOption.id,
      isCorrect: questionOption.isCorrect,
    })
    .from(questionOption)
    .where(inArray(questionOption.questionId, questionIds))
    .orderBy(asc(questionOption.position), sql`rowid asc`);
}

// List the answer slots of many questions, ordered by slot index.
export async function listSlotsOfQuestions(
  db: Db,
  questionIds: string[],
): Promise<QuestionSlotGradeRow[]> {
  if (questionIds.length === 0) {
    return [];
  }
  return db
    .select({
      questionId: questionAnswerSlot.questionId,
      slotId: questionAnswerSlot.id,
      expectedAnswer: questionAnswerSlot.expectedAnswer,
    })
    .from(questionAnswerSlot)
    .where(inArray(questionAnswerSlot.questionId, questionIds))
    .orderBy(asc(questionAnswerSlot.slotIndex), sql`rowid asc`);
}

// Load question rows by id, including soft-deleted ones. The result
// view and the grader keep the rows of soft-deleted questions.
export async function listQuestionsByIds(
  db: Db,
  questionIds: string[],
): Promise<QuestionRow[]> {
  if (questionIds.length === 0) {
    return [];
  }
  return db
    .select()
    .from(question)
    .where(inArray(question.id, questionIds))
    .orderBy(asc(question.position), sql`rowid asc`);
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
          or(isNull(question.deletedAt), inArray(question.id, questionIds)),
        );
  return db
    .select()
    .from(question)
    .where(where)
    .orderBy(asc(question.position), sql`rowid asc`);
}

// List the options of many questions for the progress view, ordered
// by position and rowid.
export async function listProgressOptions(
  db: Db,
  questionIds: string[],
): Promise<ProgressOptionRow[]> {
  if (questionIds.length === 0) {
    return [];
  }
  return db
    .select({
      questionId: questionOption.questionId,
      id: questionOption.id,
      label: questionOption.label,
      position: questionOption.position,
      isCorrect: questionOption.isCorrect,
    })
    .from(questionOption)
    .where(inArray(questionOption.questionId, questionIds))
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
    })
    .from(questionAnswerSlot)
    .where(inArray(questionAnswerSlot.questionId, questionIds))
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

// Sum the awarded scores of one header. SQLite skips null rows, so
// the sum skips the not-graded questions. Null when no grade exists.
export async function sumScoreAwarded(
  db: Db,
  submissionId: string,
): Promise<number | null> {
  const [row] = await db
    .select({
      total: sql<number | null>`sum(${questionSubmission.scoreAwarded})`,
    })
    .from(questionSubmission)
    .where(eq(questionSubmission.worksheetSubmissionId, submissionId));
  return row?.total ?? null;
}
