/**
 * INSERT and UPDATE queries for the submission tables.
 * A multi-table write runs in one D1 batch, so the rows commit
 * together or not at all.
 */

import { and, eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { Db } from "../db";
import {
  questionSubmissionAnswer,
  questionSubmissionOption,
  questionSubmission,
  worksheetSubmission,
} from "../schema";
import { listActiveQuestions } from "../question/get-question";
import { chunk } from "../../utils/chunk";
import {
  findSubmissionByPair,
  listQuestionSubmissions,
  type WorksheetSubmissionRow,
} from "./get-submission";

// One bulk INSERT binds at most 10 rows per statement. D1 allows at
// most 100 bound parameters per statement. One question submission row
// binds 7 parameters, one answer row 5, one option row 3.
const ROWS_PER_STATEMENT = 10;

type StartSubmissionInput = {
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
    .insert(worksheetSubmission)
    .values({
      id: crypto.randomUUID(),
      worksheetId: input.worksheetId,
      userId: input.userId,
      status: "in_progress",
    })
    // The unique pair (worksheet_id, user_id) guards a double click.
    .onConflictDoNothing({
      target: [worksheetSubmission.worksheetId, worksheetSubmission.userId],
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

type AnswerQuestionInput = {
  worksheetId: string;
  userId: string;
  questionId: string;
  // Choice questions: the ids of the selected options.
  optionIds: string[];
  // Text questions: the answers with their slot grades.
  answers: Array<{
    slotId: string;
    answerText: string;
    isSlotCorrect: boolean | null;
  }>;
  scoreAwarded: number | null;
  isCorrect: boolean | null;
};

// Store one graded answer in one D1 batch. Create the header on the
// first answer. When the last active question is answered, finish the
// header in the same batch.
export async function answerQuestion(
  db: Db,
  input: AnswerQuestionInput,
): Promise<void> {
  const header =
    (await findSubmissionByPair(db, input.worksheetId, input.userId)) ??
    (
      await startSubmission(db, {
        worksheetId: input.worksheetId,
        userId: input.userId,
      })
    ).row;

  const [activeQuestions, existingSubmissions] = await Promise.all([
    listActiveQuestions(db, input.worksheetId),
    listQuestionSubmissions(db, header.id),
  ]);
  const activeIds = new Set(activeQuestions.map((question) => question.id));
  const answeredActive =
    existingSubmissions.filter((row) => activeIds.has(row.questionId)).length +
    1;
  const complete = answeredActive >= activeIds.size;
  const allScoresPresent =
    input.scoreAwarded !== null &&
    existingSubmissions.every((row) => row.scoreAwarded !== null);

  const questionSubmissionId = crypto.randomUUID();
  const now = new Date();
  const statements: BatchItem<"sqlite">[] = [
    db.insert(questionSubmission).values({
      id: questionSubmissionId,
      worksheetSubmissionId: header.id,
      questionId: input.questionId,
      scoreAwarded: input.scoreAwarded,
      isCorrect: input.isCorrect,
      createdAt: now,
      updatedAt: now,
    }),
  ];

  for (const rows of chunk(input.optionIds, ROWS_PER_STATEMENT)) {
    statements.push(
      db.insert(questionSubmissionOption).values(
        rows.map((questionOptionId) => ({
          id: crypto.randomUUID(),
          questionSubmissionId,
          questionOptionId,
        })),
      ),
    );
  }

  for (const rows of chunk(input.answers, ROWS_PER_STATEMENT)) {
    statements.push(
      db.insert(questionSubmissionAnswer).values(
        rows.map((answer) => ({
          id: crypto.randomUUID(),
          questionSubmissionId,
          questionAnswerSlotId: answer.slotId,
          answerText: answer.answerText,
          isSlotCorrect: answer.isSlotCorrect,
        })),
      ),
    );
  }

  if (complete) {
    statements.push(
      db
        .update(worksheetSubmission)
        .set({
          status: allScoresPresent ? "graded" : "submitted",
          submittedAt: now,
          gradedAt: allScoresPresent ? now : null,
          updatedAt: now,
        })
        .where(
          and(
            eq(worksheetSubmission.id, header.id),
            eq(worksheetSubmission.status, "in_progress"),
          ),
        ),
    );
  }

  const [first, ...rest] = statements;
  await db.batch([first, ...rest]);
}
