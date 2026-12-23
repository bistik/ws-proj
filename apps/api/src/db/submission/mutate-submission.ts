/**
 * INSERT and UPDATE queries for the submission tables.
 * A multi-table write runs in one D1 batch, so the rows commit
 * together or not at all.
 */

import { and, eq, sql, type SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { Db } from "../db";
import {
  badgeEarning,
  badgeSetting,
  question,
  questionSubmissionAnswer,
  questionSubmissionOption,
  questionSubmission,
  worksheetSubmission,
} from "../schema";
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
  isCorrect: boolean | null;
};

// Build the UPDATE that finishes the in-progress headers of one
// worksheet when every active question holds an answer row. The
// subqueries read the state after the earlier statements of the batch.
export function buildCompletionUpdate(
  db: Db,
  input: {
    worksheetId: string;
    now: Date;
    submissionId?: string;
    extraWhere?: SQL;
  },
) {
  const at = Math.floor(input.now.getTime() / 1000);
  const allGradesPresent = sql<boolean>`not exists (
    select 1 from ${questionSubmission}
    where ${questionSubmission.worksheetSubmissionId} = ${worksheetSubmission.id}
      and ${questionSubmission.isCorrect} is null
  )`;
  const conditions: SQL[] = [
    eq(worksheetSubmission.worksheetId, input.worksheetId),
    eq(worksheetSubmission.status, "in_progress"),
    sql`not exists (
      select 1 from ${question}
      where ${question.worksheetId} = ${input.worksheetId}
        and ${question.deletedAt} is null
        and not exists (
          select 1 from ${questionSubmission}
          where ${questionSubmission.worksheetSubmissionId} = ${worksheetSubmission.id}
            and ${questionSubmission.questionId} = ${question.id}
        )
    )`,
    sql`exists (
      select 1 from ${questionSubmission}
      where ${questionSubmission.worksheetSubmissionId} = ${worksheetSubmission.id}
    )`,
  ];
  if (input.submissionId !== undefined) {
    conditions.push(eq(worksheetSubmission.id, input.submissionId));
  }
  if (input.extraWhere !== undefined) {
    conditions.push(input.extraWhere);
  }
  return db
    .update(worksheetSubmission)
    .set({
      status: sql<string>`case when ${allGradesPresent} then 'graded' else 'submitted' end`,
      submittedAt: input.now,
      gradedAt: sql<Date | null>`case when ${allGradesPresent} then ${at} else null end`,
      updatedAt: input.now,
    })
    .where(and(...conditions));
}

// Build the INSERT that awards one badge for a graded submission. The
// SELECT reads the completion update of the same batch. No row is
// written when the setting is missing or the status is not graded.
function buildAwardInsert(
  db: Db,
  input: { submissionId: string; awardId: string; at: number },
) {
  const total = sql<number>`(
    select count(*) from ${questionSubmission}
    where ${questionSubmission.worksheetSubmissionId} = ${worksheetSubmission.id}
  )`;
  const correct = sql<number>`(
    select count(*) from ${questionSubmission}
    where ${questionSubmission.worksheetSubmissionId} = ${worksheetSubmission.id}
      and ${questionSubmission.isCorrect} = 1
  )`;
  const wrong = sql<number>`(${total} - ${correct})`;
  const rounded = sql<number>`((${correct} * 200 + ${total}) / (2 * ${total}))`;
  const badgeId = sql<string>`case
    when ${rounded} >= 90 or (${total} >= 5 and ${wrong} <= 1)
      then ${badgeSetting.goldBadgeId}
    when ${rounded} >= 80
      then ${badgeSetting.silverBadgeId}
    else ${badgeSetting.completionBadgeId}
  end`;
  return db
    .insert(badgeEarning)
    .select(
      sql`
        select
          ${input.awardId},
          ${worksheetSubmission.userId},
          ${badgeId},
          ${worksheetSubmission.id},
          ${input.at}
        from ${worksheetSubmission}
        inner join ${badgeSetting}
          on ${badgeSetting.id} = 'default'
          and ${badgeSetting.worksheetId} is null
        where ${worksheetSubmission.id} = ${input.submissionId}
          and ${worksheetSubmission.status} = 'graded'
      `,
    )
    .returning({ id: badgeEarning.id });
}

// Store one graded answer in one D1 batch. Create the header on the
// first answer. The completion update and the award insert read the
// rows after the answer inserts.
export async function answerQuestion(
  db: Db,
  input: AnswerQuestionInput,
): Promise<{ awardId: string | null }> {
  const header =
    (await findSubmissionByPair(db, input.worksheetId, input.userId)) ??
    (
      await startSubmission(db, {
        worksheetId: input.worksheetId,
        userId: input.userId,
      })
    ).row;

  const questionSubmissionId = crypto.randomUUID();
  const now = new Date();
  const statements: BatchItem<"sqlite">[] = [
    db.insert(questionSubmission).values({
      id: questionSubmissionId,
      worksheetSubmissionId: header.id,
      questionId: input.questionId,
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

  const awardId = crypto.randomUUID();
  statements.push(
    buildCompletionUpdate(db, {
      worksheetId: input.worksheetId,
      submissionId: header.id,
      now,
    }),
  );
  statements.push(
    buildAwardInsert(db, {
      submissionId: header.id,
      awardId,
      at: Math.floor(now.getTime() / 1000),
    }),
  );

  const [first, ...rest] = statements;
  const results = await db.batch([first, ...rest]);
  const rows = results[results.length - 1] as Array<{ id: string }>;
  return { awardId: rows[0]?.id ?? null };
}
