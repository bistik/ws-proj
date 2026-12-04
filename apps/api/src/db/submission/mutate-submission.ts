/**
 * INSERT, DELETE, and UPDATE queries for the submission tables.
 * A multi-table write runs in one D1 batch, so the rows commit
 * together or not at all.
 */

import { and, eq, inArray } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { Db } from "../db";
import {
  questionSubmissionAnswers,
  questionSubmissionOptions,
  questionSubmissions,
  worksheetSubmissions,
} from "../schema";
import {
  findSubmissionByPair,
  type WorksheetSubmissionRow,
} from "./get-submission";

// One bulk INSERT binds at most 10 rows per statement. D1 allows at
// most 100 bound parameters per statement. One question submission row
// binds 7 parameters, one answer row 5, one option row 3.
const ROWS_PER_STATEMENT = 10;

// Split one array into chunks of ROWS_PER_STATEMENT rows.
function chunk<T>(rows: T[]): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < rows.length; index += ROWS_PER_STATEMENT) {
    chunks.push(rows.slice(index, index + ROWS_PER_STATEMENT));
  }
  return chunks;
}

export type StartSubmissionInput = {
  worksheetId: string;
  userId: string;
};

// Start one submission: insert a new header, or return the existing
// header of the same pair (worksheet id, user id).
export async function startSubmission(
  db: Db,
  input: StartSubmissionInput,
): Promise<{ row: WorksheetSubmissionRow; created: boolean }> {
  const [row] = await db
    .insert(worksheetSubmissions)
    .values({
      id: crypto.randomUUID(),
      worksheetId: input.worksheetId,
      userId: input.userId,
      status: "in_progress",
    })
    // The unique pair (worksheet_id, user_id) guards a double click.
    .onConflictDoNothing({
      target: [worksheetSubmissions.worksheetId, worksheetSubmissions.userId],
    })
    .returning();
  if (row) {
    return { row, created: true };
  }

  const existing = await findSubmissionByPair(
    db,
    input.worksheetId,
    input.userId,
  );
  if (!existing) {
    // Unreachable after a conflict. Keep the type honest.
    throw new Error("The submission vanished between insert and select");
  }
  return { row: existing, created: false };
}

export type SaveQuestionAnswerInput = {
  submissionId: string;
  questionId: string;
  // Choice questions: the ids of the selected options.
  optionIds: string[];
  // Text questions: the answers of the learner.
  answers: Array<{ slotId: string; answerText: string }>;
};

// Save the answer of one question. A repeated save replaces the old
// rows. The write runs in one D1 batch and sets no grades.
export async function saveQuestionAnswer(
  db: Db,
  input: SaveQuestionAnswerInput,
): Promise<void> {
  const questionSubmissionId = crypto.randomUUID();
  const now = new Date();

  // The replace strategy: delete the old rows by the pair, then
  // insert the new rows. The deletes run inside the batch, so two
  // parallel saves both succeed and the second one wins.
  const pairScope = and(
    eq(questionSubmissions.worksheetSubmissionId, input.submissionId),
    eq(questionSubmissions.questionId, input.questionId),
  );
  const existingIds = db
    .select({ id: questionSubmissions.id })
    .from(questionSubmissions)
    .where(pairScope);

  const statements: BatchItem<"sqlite">[] = [
    db
      .delete(questionSubmissionOptions)
      .where(
        inArray(
          questionSubmissionOptions.questionSubmissionId,
          existingIds,
        ),
      ),
    db
      .delete(questionSubmissionAnswers)
      .where(
        inArray(questionSubmissionAnswers.questionSubmissionId, existingIds),
      ),
    db.delete(questionSubmissions).where(pairScope),
    db.insert(questionSubmissions).values({
      id: questionSubmissionId,
      worksheetSubmissionId: input.submissionId,
      questionId: input.questionId,
      scoreAwarded: null,
      isCorrect: null,
      createdAt: now,
      updatedAt: now,
    }),
  ];

  for (const rows of chunk(input.optionIds)) {
    statements.push(
      db
        .insert(questionSubmissionOptions)
        .values(
          rows.map((questionOptionId) => ({
            id: crypto.randomUUID(),
            questionSubmissionId,
            questionOptionId,
          })),
        ),
    );
  }

  for (const rows of chunk(input.answers)) {
    statements.push(
      db
        .insert(questionSubmissionAnswers)
        .values(
          rows.map((answer) => ({
            id: crypto.randomUUID(),
            questionSubmissionId,
            questionAnswerSlotId: answer.slotId,
            answerText: answer.answerText,
            isSlotCorrect: null,
          })),
        ),
    );
  }

  // statements is never empty: the deletes and the insert always run.
  const [first, ...rest] = statements;
  await db.batch([first, ...rest]);
}

// One question submission of the final submit, with its grade inline.
export type FinalSubmitQuestion = {
  questionId: string;
  scoreAwarded: number | null;
  isCorrect: boolean | null;
  // Choice questions: the ids of the selected options.
  optionIds: string[];
  // Text questions: the answer rows, with the slot grades inline.
  answers: Array<{
    slotId: string;
    answerText: string;
    isSlotCorrect: boolean | null;
  }>;
};

export type FinalSubmitInput = {
  submissionId: string;
  // "graded" when no question submission holds a null score. Else
  // "submitted".
  status: "submitted" | "graded";
  // The ids of the existing question submissions. Their detail rows
  // get deleted before the rewrite.
  existingSubmissionIds: string[];
  // Every question submission of the header after the submit.
  questions: FinalSubmitQuestion[];
};

// Write the final submit in one D1 batch. The header update matches
// only an in_progress row and returns undefined when another submit
// already closed the attempt.
export async function finalSubmit(
  db: Db,
  input: FinalSubmitInput,
): Promise<WorksheetSubmissionRow | undefined> {
  const now = new Date();
  const headerUpdate = db
    .update(worksheetSubmissions)
    .set({
      status: input.status,
      submittedAt: now,
      gradedAt: input.status === "graded" ? now : null,
      updatedAt: now,
    })
    // One attempt per worksheet: the update moves only a header that
    // is still in progress.
    .where(
      and(
        eq(worksheetSubmissions.id, input.submissionId),
        eq(worksheetSubmissions.status, "in_progress"),
      ),
    )
    .returning();

  const statements: [typeof headerUpdate, ...BatchItem<"sqlite">[]] = [
    headerUpdate,
  ];

  if (input.existingSubmissionIds.length > 0) {
    statements.push(
      db
        .delete(questionSubmissionOptions)
        .where(
          inArray(
            questionSubmissionOptions.questionSubmissionId,
            input.existingSubmissionIds,
          ),
        ),
      db
        .delete(questionSubmissionAnswers)
        .where(
          inArray(
            questionSubmissionAnswers.questionSubmissionId,
            input.existingSubmissionIds,
          ),
        ),
    );
  }
  statements.push(
    db
      .delete(questionSubmissions)
      .where(
        eq(
          questionSubmissions.worksheetSubmissionId,
          input.submissionId,
        ),
      ),
  );

  // The batch rewrites every question submission, so every row gets a
  // new id.
  const submissionIds = new Map(
    input.questions.map((question) => [
      question.questionId,
      crypto.randomUUID(),
    ] as const),
  );

  const questionRows = input.questions.map((question) => ({
    id: submissionIds.get(question.questionId)!,
    worksheetSubmissionId: input.submissionId,
    questionId: question.questionId,
    scoreAwarded: question.scoreAwarded,
    isCorrect: question.isCorrect,
    createdAt: now,
    updatedAt: now,
  }));
  for (const rows of chunk(questionRows)) {
    statements.push(db.insert(questionSubmissions).values(rows));
  }

  const optionRows = input.questions.flatMap((question) =>
    question.optionIds.map((questionOptionId) => ({
      id: crypto.randomUUID(),
      questionSubmissionId: submissionIds.get(question.questionId)!,
      questionOptionId,
    })),
  );
  for (const rows of chunk(optionRows)) {
    statements.push(db.insert(questionSubmissionOptions).values(rows));
  }

  const answerRows = input.questions.flatMap((question) =>
    question.answers.map((answer) => ({
      id: crypto.randomUUID(),
      questionSubmissionId: submissionIds.get(question.questionId)!,
      questionAnswerSlotId: answer.slotId,
      answerText: answer.answerText,
      isSlotCorrect: answer.isSlotCorrect,
    })),
  );
  for (const rows of chunk(answerRows)) {
    statements.push(db.insert(questionSubmissionAnswers).values(rows));
  }

  const [headerRows] = await db.batch(statements);
  const [row] = headerRows;
  return row;
}
