/**
 * INSERT and UPDATE queries for the question tables.
 *
 * The UPDATE queries filter by worksheet and by deleted_at inside the
 * SQL statement. They return undefined when the row is missing or
 * soft-deleted. The routes check the worksheet owner before they call
 * these functions.
 *
 * Options are written at question creation, through the option
 * sub-resource endpoints, and through the question update endpoint.
 * A question row keeps its id,
 * so submitted answers still reference it after an update. Every
 * write that touches a question, its answer slots, and its options
 * runs in one D1 batch, so the rows commit together or not at all.
 */

import { and, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { Db } from "../db";
import {
  question,
  questionAnswerSlot,
  questionOption,
  worksheetSubmission,
} from "../schema";
import { buildCompletionUpdate } from "../submission/mutate-submission";
import type { QuestionOptionRow, QuestionRow } from "./get-question";

type InsertOptionInput = {
  id: string;
  label: string;
  position: number;
  isCorrect: boolean;
};

type InsertAnswerSlotInput = {
  id: string;
  slotIndex: number;
  slotLabel: string | null;
  expectedAnswer: string | null;
  answerFormat: string;
  fieldSize: string;
};

export type InsertQuestionInput = {
  id: string;
  worksheetId: string;
  position: number;
  questionType: string;
  promptText: string | null;
  promptImageUrl: string | null;
  options: InsertOptionInput[];
  answerSlots: InsertAnswerSlotInput[];
};

// Insert one question with its options and answer slots in one D1
// batch. The batch also reopens finished submissions of the worksheet,
// so learners can answer the new question. A question never stays in
// the database without its options or answer slots.
export async function insertQuestion(
  db: Db,
  input: InsertQuestionInput,
): Promise<QuestionRow> {
  const insertQuestionRow = db
    .insert(question)
    .values({
      id: input.id,
      worksheetId: input.worksheetId,
      position: input.position,
      questionType: input.questionType,
      promptText: input.promptText,
      promptImageUrl: input.promptImageUrl,
    })
    .returning();

  // The statements of the batch. The first one always runs. The two
  // others run only when the question has rows for them.
  const statements: [typeof insertQuestionRow, ...BatchItem<"sqlite">[]] = [
    insertQuestionRow,
  ];

  // One bulk INSERT, not one INSERT per row. drizzle-orm writes all
  // rows in one statement with one value tuple per row. One option
  // binds 5 parameters. D1 allows at most 100 bound parameters per
  // statement, so the create schema limits the options to 20 rows
  // (see src/schemas/v1/question.ts).
  if (input.options.length > 0) {
    statements.push(
      db.insert(questionOption).values(
        input.options.map((option) => ({
          questionId: input.id,
          ...option,
        })),
      ),
    );
  }

  // One answer slot binds 7 parameters. D1 allows at most 100 bound
  // parameters per statement, so split the bulk INSERT into chunks of
  // at most 14 rows. The create schema limits the answer slots to 20.
  const maxSlotsPerInsert = Math.floor(100 / 7);
  for (
    let index = 0;
    index < input.answerSlots.length;
    index += maxSlotsPerInsert
  ) {
    const chunk = input.answerSlots.slice(index, index + maxSlotsPerInsert);
    statements.push(
      db.insert(questionAnswerSlot).values(
        chunk.map((slot) => ({
          questionId: input.id,
          ...slot,
        })),
      ),
    );
  }

  // A new active question reopens the finished submissions of the
  // worksheet. The completion update closes them again after the last
  // answer.
  statements.push(
    db
      .update(worksheetSubmission)
      .set({
        status: "in_progress",
        submittedAt: null,
        gradedAt: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(worksheetSubmission.worksheetId, input.worksheetId),
          sql`${worksheetSubmission.status} in ('submitted', 'graded')`,
        ),
      ),
  );

  const [questionRows] = await db.batch(statements);
  const [row] = questionRows;
  return row;
}

export type UpdateQuestionInput = {
  id: string;
  worksheetId: string;
  position?: number;
  promptText?: string | null;
  promptImageUrl?: string | null;
};

export type UpdateAnswerSlotInput = {
  slotIndex: number;
  slotLabel: string | null;
  expectedAnswer: string | null;
  answerFormat: string;
  fieldSize: string;
};

export type UpdateOptionInput = {
  id: string;
  label: string;
  isCorrect: boolean;
};

// Update one question, its answer slots, and its options in one D1
// batch. Removed options soft-delete in the same commit. Returns
// undefined when the question row is missing or soft-deleted.
export async function updateQuestionWithRelations(
  db: Db,
  input: UpdateQuestionInput,
  slots: UpdateAnswerSlotInput[],
  options: UpdateOptionInput[] = [],
  newOptions: InsertOptionInput[] = [],
  removedOptionIds: string[] = [],
): Promise<QuestionRow | undefined> {
  const questionUpdate = buildQuestionUpdate(db, input);
  const now = new Date();
  // Drizzle types a filtered UPDATE as an Omit of the builder, so the
  // cast to the batch tuple type is required.
  const statements = [
    questionUpdate,
    ...slots.map((slot) =>
      db
        .update(questionAnswerSlot)
        .set({
          slotLabel: slot.slotLabel,
          expectedAnswer: slot.expectedAnswer,
          answerFormat: slot.answerFormat,
          fieldSize: slot.fieldSize,
        })
        .where(
          and(
            eq(questionAnswerSlot.questionId, input.id),
            eq(questionAnswerSlot.slotIndex, slot.slotIndex),
          ),
        ),
    ),
    ...options.map((option) =>
      db
        .update(questionOption)
        .set({
          label: option.label,
          isCorrect: option.isCorrect,
        })
        .where(
          and(
            eq(questionOption.questionId, input.id),
            eq(questionOption.id, option.id),
            isNull(questionOption.deletedAt),
          ),
        ),
    ),
    ...(newOptions.length > 0
      ? [
          db.insert(questionOption).values(
            newOptions.map((option) => ({
              questionId: input.id,
              ...option,
            })),
          ),
        ]
      : []),
    ...(removedOptionIds.length > 0
      ? [
          db
            .update(questionOption)
            .set({ deletedAt: now })
            .where(
              and(
                eq(questionOption.questionId, input.id),
                inArray(questionOption.id, removedOptionIds),
                isNull(questionOption.deletedAt),
              ),
            ),
        ]
      : []),
  ] as unknown as [typeof questionUpdate, ...BatchItem<"sqlite">[]];

  const [questionRows] = await db.batch(statements);
  const [row] = questionRows;
  return row;
}

// Update one active question inside one worksheet. Only the scalar
// fields change. Options and answer slots stay unchanged.
export async function updateQuestion(
  db: Db,
  input: UpdateQuestionInput,
): Promise<QuestionRow | undefined> {
  const [row] = await buildQuestionUpdate(db, input);
  return row;
}

// Build the UPDATE statement for the scalar fields of one active
// question inside one worksheet.
function buildQuestionUpdate(db: Db, input: UpdateQuestionInput) {
  const patch: Partial<typeof question.$inferInsert> = {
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

  return db
    .update(question)
    .set(patch)
    .where(
      and(
        eq(question.id, input.id),
        eq(question.worksheetId, input.worksheetId),
        isNull(question.deletedAt),
      ),
    )
    .returning();
}

export type SwapQuestionPositionsInput = {
  worksheetId: string;
  targetId: string;
  targetPosition: number;
  adjacentId: string;
  adjacentPosition: number;
  temporaryPosition: number;
};

// Swap the positions of two active questions in one D1 batch. The
// target moves to a temporary position first, so the unique index never
// sees a duplicate active position. The batch changes no row when either
// question is no longer active at the position read before the batch.
export async function swapQuestionPositions(
  db: Db,
  input: SwapQuestionPositionsInput,
): Promise<QuestionRow | undefined> {
  const now = new Date();
  const move = (
    id: string,
    fromPosition: number,
    toPosition: number,
    guard?: SQL,
  ) =>
    db
      .update(question)
      .set({ position: toPosition, updatedAt: now })
      .where(
        and(
          eq(question.id, id),
          eq(question.worksheetId, input.worksheetId),
          eq(question.position, fromPosition),
          isNull(question.deletedAt),
          guard,
        ),
      )
      .returning();

  // Both rows must stay active at the positions read before the batch.
  const adjacentStillActive = sql`exists (
    select 1 from question as adjacent
    where adjacent.id = ${input.adjacentId}
      and adjacent.worksheet_id = ${input.worksheetId}
      and adjacent.position = ${input.adjacentPosition}
      and adjacent.deleted_at is null
  )`;
  // changes() reads the row count of the previous statement in the batch.
  const previousChanged = sql`changes() > 0`;

  const toTemporary = move(
    input.targetId,
    input.targetPosition,
    input.temporaryPosition,
    adjacentStillActive,
  );
  const adjacentToTarget = move(
    input.adjacentId,
    input.adjacentPosition,
    input.targetPosition,
    previousChanged,
  );
  const targetToAdjacent = move(
    input.targetId,
    input.temporaryPosition,
    input.adjacentPosition,
    previousChanged,
  );
  const statements = [
    toTemporary,
    adjacentToTarget,
    targetToAdjacent,
  ] as unknown as [typeof toTemporary, ...BatchItem<"sqlite">[]];

  const results = await db.batch(statements);
  const targetRows = results[2] as QuestionRow[];
  return targetRows[0];
}

export type InsertQuestionOptionInput = {
  id: string;
  questionId: string;
  label: string;
  position: number;
  isCorrect: boolean;
};

// Insert one active option of an existing question.
export async function insertQuestionOption(
  db: Db,
  input: InsertQuestionOptionInput,
): Promise<QuestionOptionRow> {
  const [row] = await db
    .insert(questionOption)
    .values({
      id: input.id,
      questionId: input.questionId,
      label: input.label,
      position: input.position,
      isCorrect: input.isCorrect,
    })
    .returning();
  return row;
}

export type SoftDeleteQuestionOptionInput = {
  id: string;
  questionId: string;
};

// Soft delete one active option of one question. The row stays in the
// database so submission rows keep their reference.
export async function softDeleteQuestionOption(
  db: Db,
  input: SoftDeleteQuestionOptionInput,
): Promise<QuestionOptionRow | undefined> {
  const [row] = await db
    .update(questionOption)
    .set({ deletedAt: new Date() })
    .where(
      and(
        eq(questionOption.id, input.id),
        eq(questionOption.questionId, input.questionId),
        isNull(questionOption.deletedAt),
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
// in the database. The same batch finishes submissions whose active
// questions are all answered.
export async function softDeleteQuestion(
  db: Db,
  input: SoftDeleteQuestionInput,
): Promise<QuestionRow | undefined> {
  const now = new Date();
  const remove = db
    .update(question)
    .set({ deletedAt: now })
    .where(
      and(
        eq(question.id, input.id),
        eq(question.worksheetId, input.worksheetId),
        isNull(question.deletedAt),
      ),
    )
    .returning();
  // changes() reads the row count of the previous statement in the batch.
  const finish = buildCompletionUpdate(db, {
    worksheetId: input.worksheetId,
    now,
    extraWhere: sql`changes() > 0`,
  });
  const statements = [remove, finish] as unknown as [
    typeof remove,
    typeof finish,
    ...BatchItem<"sqlite">[],
  ];
  const [questionRows] = await db.batch(statements);
  return questionRows[0];
}
