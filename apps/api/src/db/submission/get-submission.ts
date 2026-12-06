/**
 * SELECT queries for the submission tables.
 * The queries never check the worksheet owner. The routes decide who
 * may read a row.
 */

import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { Db } from "../db";
import {
  questionAnswerSlots,
  questionOptions,
  questions,
  questionSubmissionAnswers,
  questionSubmissionOptions,
  questionSubmissions,
  user,
  worksheet,
  worksheetSubmissions,
} from "../schema";
import type { QuestionRow } from "../question/get-question";

// One row of the worksheet_submissions table.
export type WorksheetSubmissionRow = typeof worksheetSubmissions.$inferSelect;

// One row of the question_submissions table.
export type QuestionSubmissionRow =
  typeof questionSubmissions.$inferSelect;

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

// Load one submission header by id.
export async function findSubmissionById(
  db: Db,
  id: string,
): Promise<WorksheetSubmissionRow | undefined> {
  const [row] = await db
    .select()
    .from(worksheetSubmissions)
    .where(eq(worksheetSubmissions.id, id))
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
    .from(worksheetSubmissions)
    .where(
      and(
        eq(worksheetSubmissions.worksheetId, worksheetId),
        eq(worksheetSubmissions.userId, userId),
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
    .from(questionSubmissions)
    .where(eq(questionSubmissions.worksheetSubmissionId, submissionId));
}

export type ListSubmissionsOptions = {
  // Limit the rows to one learner. The worksheet owner sends no value.
  forUserId?: string;
  page: number;
  limit: number;
  order: "asc" | "desc";
};

// List one page of submissions of one worksheet. Also count all of
// them. The order sorts by created_at, with rowid as the tiebreaker.
export async function listSubmissionsByWorksheet(
  db: Db,
  worksheetId: string,
  options: ListSubmissionsOptions,
): Promise<{ rows: WorksheetSubmissionRow[]; total: number }> {
  const scope =
    options.forUserId === undefined
      ? eq(worksheetSubmissions.worksheetId, worksheetId)
      : and(
          eq(worksheetSubmissions.worksheetId, worksheetId),
          eq(worksheetSubmissions.userId, options.forUserId),
        );

  // created_at has second precision. rowid breaks the tie of one
  // second.
  const orderBy =
    options.order === "asc"
      ? [asc(worksheetSubmissions.createdAt), sql`rowid asc`]
      : [desc(worksheetSubmissions.createdAt), sql`rowid desc`];

  const [rows, [countRow]] = await Promise.all([
    db
      .select()
      .from(worksheetSubmissions)
      .where(scope)
      .orderBy(...orderBy)
      .limit(options.limit)
      .offset((options.page - 1) * options.limit),
    db
      .select({ count: sql<number>`count(*)` })
      .from(worksheetSubmissions)
      .where(scope),
  ]);

  return { rows, total: Number(countRow?.count ?? 0) };
}

// One submission row plus the worksheet title and the submitter name,
// read through the join with the worksheet and user tables.
export type OwnedSubmissionRow = {
  submission: WorksheetSubmissionRow;
  worksheetTitle: string;
  submitterName: string;
};

// List one page of submissions to the active worksheets of one owner.
// Also count all of them. The join keeps only the rows whose worksheet
// belongs to the owner. The order sorts by created_at, with the
// submission rowid as the tiebreaker.
export async function listSubmissionsToOwnedWorksheets(
  db: Db,
  ownerId: string,
  options: ListSubmissionsOptions,
): Promise<{ rows: OwnedSubmissionRow[]; total: number }> {
  const owned = and(eq(worksheet.userId, ownerId), isNull(worksheet.deletedAt));

  // created_at has second precision. The submission rowid breaks the
  // tie of one second.
  const orderBy =
    options.order === "asc"
      ? [
          asc(worksheetSubmissions.createdAt),
          sql`worksheet_submissions.rowid asc`,
        ]
      : [
          desc(worksheetSubmissions.createdAt),
          sql`worksheet_submissions.rowid desc`,
        ];

  const [rows, [countRow]] = await Promise.all([
    db
      .select({
        submission: worksheetSubmissions,
        worksheetTitle: worksheet.title,
        submitterName: user.name,
      })
      .from(worksheetSubmissions)
      .innerJoin(worksheet, eq(worksheetSubmissions.worksheetId, worksheet.id))
      .innerJoin(user, eq(worksheetSubmissions.userId, user.id))
      .where(owned)
      .orderBy(...orderBy)
      .limit(options.limit)
      .offset((options.page - 1) * options.limit),
    db
      .select({ count: sql<number>`count(*)` })
      .from(worksheetSubmissions)
      .innerJoin(worksheet, eq(worksheetSubmissions.worksheetId, worksheet.id))
      .where(owned),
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
      questionSubmissionId: questionSubmissionOptions.questionSubmissionId,
      questionOptionId: questionSubmissionOptions.questionOptionId,
    })
    .from(questionSubmissionOptions)
    .innerJoin(
      questionOptions,
      eq(questionSubmissionOptions.questionOptionId, questionOptions.id),
    )
    .where(
      inArray(questionSubmissionOptions.questionSubmissionId, submissionIds),
    )
    .orderBy(asc(questionOptions.position), sql`question_options.rowid asc`);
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
      questionSubmissionId: questionSubmissionAnswers.questionSubmissionId,
      questionAnswerSlotId: questionSubmissionAnswers.questionAnswerSlotId,
      answerText: questionSubmissionAnswers.answerText,
      isSlotCorrect: questionSubmissionAnswers.isSlotCorrect,
    })
    .from(questionSubmissionAnswers)
    .innerJoin(
      questionAnswerSlots,
      eq(
        questionSubmissionAnswers.questionAnswerSlotId,
        questionAnswerSlots.id,
      ),
    )
    .where(
      inArray(questionSubmissionAnswers.questionSubmissionId, submissionIds),
    )
    .orderBy(
      asc(questionAnswerSlots.slotIndex),
      sql`question_answer_slots.rowid asc`,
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
      questionId: questionOptions.questionId,
      optionId: questionOptions.id,
      isCorrect: questionOptions.isCorrect,
    })
    .from(questionOptions)
    .where(inArray(questionOptions.questionId, questionIds))
    .orderBy(asc(questionOptions.position), sql`rowid asc`);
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
      questionId: questionAnswerSlots.questionId,
      slotId: questionAnswerSlots.id,
      expectedAnswer: questionAnswerSlots.expectedAnswer,
    })
    .from(questionAnswerSlots)
    .where(inArray(questionAnswerSlots.questionId, questionIds))
    .orderBy(asc(questionAnswerSlots.slotIndex), sql`rowid asc`);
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
    .from(questions)
    .where(inArray(questions.id, questionIds))
    .orderBy(asc(questions.position), sql`rowid asc`);
}

// List the questions of the result view: the active questions plus
// the given question ids. A soft-deleted question appears when it
// holds submission rows.
export async function listViewQuestions(
  db: Db,
  worksheetId: string,
  questionIds: string[],
): Promise<QuestionRow[]> {
  const scope = eq(questions.worksheetId, worksheetId);
  const where =
    questionIds.length === 0
      ? and(scope, isNull(questions.deletedAt))
      : and(
          scope,
          or(isNull(questions.deletedAt), inArray(questions.id, questionIds)),
        );
  return db
    .select()
    .from(questions)
    .where(where)
    .orderBy(asc(questions.position), sql`rowid asc`);
}

// Sum the awarded scores of one header. SQLite skips null rows, so
// the sum skips the not-graded questions. Null when no grade exists.
export async function sumScoreAwarded(
  db: Db,
  submissionId: string,
): Promise<number | null> {
  const [row] = await db
    .select({
      total: sql<number | null>`sum(${questionSubmissions.scoreAwarded})`,
    })
    .from(questionSubmissions)
    .where(eq(questionSubmissions.worksheetSubmissionId, submissionId));
  return row?.total ?? null;
}
