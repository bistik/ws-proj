/**
 * INSERT and UPDATE queries for the worksheet table.
 *
 * The UPDATE queries filter by owner and by deleted_at inside the SQL
 * statement. So no other request can change a row between the check
 * and the update. They return undefined when the row is missing,
 * soft-deleted, or owned by another user.
 */

import { and, eq, isNull, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { Db } from "../db";
import {
  question,
  questionAnswerSlot,
  questionOption,
  worksheet,
} from "../schema";
import {
  listActiveOptionsByQuestionIds,
  listActiveQuestions,
  listAnswerSlotsByQuestionIds,
} from "../question/get-question";
import {
  findMaxActiveWorksheetPosition,
  type WorksheetRow,
} from "./get-worksheet";

export type InsertWorksheetInput = {
  id: string;
  title: string;
  userId: string;
  // Unit of the worksheet. Null means it belongs to no unit.
  unitId: string | null;
};

// Detect a violation of the active unit position unique index.
function isWorksheetPositionConflict(error: unknown): boolean {
  let current: unknown = error;
  while (current instanceof Error) {
    if (
      current.message.includes("UNIQUE constraint failed") &&
      current.message.includes("worksheet.position")
    ) {
      return true;
    }
    current = current.cause;
  }
  return false;
}

// Insert one worksheet. Return the stored row.
export async function insertWorksheet(
  db: Db,
  input: InsertWorksheetInput,
): Promise<WorksheetRow> {
  if (input.unitId === null) {
    const [row] = await db
      .insert(worksheet)
      .values({ ...input, position: null })
      .returning();
    return row;
  }
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const position =
      (await findMaxActiveWorksheetPosition(db, input.unitId)) + 1;
    try {
      const [row] = await db
        .insert(worksheet)
        .values({ ...input, position })
        .returning();
      return row;
    } catch (error) {
      lastError = error;
      if (!isWorksheetPositionConflict(error)) {
        throw error;
      }
    }
  }
  throw lastError;
}

export type UpdateWorksheetInput = {
  id: string;
  userId: string;
  title?: string;
  isPublished?: boolean;
  // Null removes the unit assignment. Undefined changes nothing.
  unitId?: string | null;
};

// Update the title, the publish flag, and the unit of one active
// worksheet of one owner. Only the fields the input has change. The
// publish flag sets and unsets at any time.
export async function updateWorksheet(
  db: Db,
  input: UpdateWorksheetInput,
): Promise<WorksheetRow | undefined> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const [existing] = await db
      .select()
      .from(worksheet)
      .where(
        and(
          eq(worksheet.id, input.id),
          eq(worksheet.userId, input.userId),
          isNull(worksheet.deletedAt),
        ),
      )
      .limit(1);
    if (!existing) {
      return undefined;
    }

    const patch: Partial<typeof worksheet.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (input.title !== undefined) {
      patch.title = input.title;
    }
    if (input.isPublished !== undefined) {
      patch.isPublished = input.isPublished;
    }
    if (input.unitId !== undefined) {
      patch.unitId = input.unitId;
      if (input.unitId === existing.unitId) {
        patch.position = existing.position;
      } else if (input.unitId === null) {
        patch.position = null;
      } else {
        patch.position =
          (await findMaxActiveWorksheetPosition(db, input.unitId)) + 1;
      }
    }

    try {
      const [row] = await db
        .update(worksheet)
        .set(patch)
        .where(
          and(
            eq(worksheet.id, input.id),
            eq(worksheet.userId, input.userId),
            isNull(worksheet.deletedAt),
          ),
        )
        .returning();
      return row;
    } catch (error) {
      lastError = error;
      if (!isWorksheetPositionConflict(error)) {
        throw error;
      }
    }
  }
  throw lastError;
}

export type SoftDeleteInput = {
  id: string;
  userId: string;
};

// Soft delete one active worksheet of one owner. The row stays in the
// database. deleted_at is set, so it disappears from all queries.
export async function softDeleteWorksheet(
  db: Db,
  input: SoftDeleteInput,
): Promise<WorksheetRow | undefined> {
  const [row] = await db
    .update(worksheet)
    .set({ deletedAt: new Date() })
    .where(
      and(
        eq(worksheet.id, input.id),
        eq(worksheet.userId, input.userId),
        isNull(worksheet.deletedAt),
      ),
    )
    .returning();
  return row;
}

// Build the copy title. Keep the prefix, cap the length at 255, and
// remove trailing whitespace after truncation.
function copyTitle(title: string): string {
  return `Copy of ${title}`.slice(0, 255).trimEnd();
}

// Group rows by question id and keep their query order inside a group.
function groupByQuestionId<T extends { questionId: string }>(
  rows: T[],
): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(row.questionId);
    if (group) {
      group.push(row);
    } else {
      groups.set(row.questionId, [row]);
    }
  }
  return groups;
}

// Copy one active worksheet with its active questions, options, and
// answer slots into a new draft. All inserts run in one D1 batch, so a
// failure leaves no partial copy.
export async function copyWorksheet(
  db: Db,
  source: WorksheetRow,
): Promise<WorksheetRow> {
  const newWorksheetId = crypto.randomUUID();
  const sourceQuestions = await listActiveQuestions(db, source.id);
  const sourceQuestionIds = sourceQuestions.map((row) => row.id);
  const [sourceOptions, sourceSlots] = await Promise.all([
    listActiveOptionsByQuestionIds(db, sourceQuestionIds),
    listAnswerSlotsByQuestionIds(db, sourceQuestionIds),
  ]);
  const optionsByQuestion = groupByQuestionId(sourceOptions);
  const slotsByQuestion = groupByQuestionId(sourceSlots);

  const questionIds = new Map<string, string>();
  const newQuestions = sourceQuestions.map((row) => {
    const id = crypto.randomUUID();
    questionIds.set(row.id, id);
    return {
      id,
      worksheetId: newWorksheetId,
      position: row.position,
      questionType: row.questionType,
      promptText: row.promptText,
      promptImageUrl: row.promptImageUrl,
    };
  });

  const newOptions: Array<{
    id: string;
    questionId: string;
    label: string;
    position: number;
    isCorrect: boolean;
  }> = [];
  const newSlots: Array<{
    id: string;
    questionId: string;
    slotIndex: number;
    slotLabel: string | null;
    expectedAnswer: string | null;
    answerFormat: string;
    fieldSize: string;
  }> = [];

  for (const row of sourceQuestions) {
    const questionId = questionIds.get(row.id)!;
    for (const option of optionsByQuestion.get(row.id) ?? []) {
      newOptions.push({
        id: crypto.randomUUID(),
        questionId,
        label: option.label,
        position: option.position,
        isCorrect: option.isCorrect,
      });
    }
    for (const slot of slotsByQuestion.get(row.id) ?? []) {
      newSlots.push({
        id: crypto.randomUUID(),
        questionId,
        slotIndex: slot.slotIndex,
        slotLabel: slot.slotLabel,
        expectedAnswer: slot.expectedAnswer,
        answerFormat: slot.answerFormat,
        fieldSize: slot.fieldSize,
      });
    }
  }

  const insertCopy = (position: number | null) => {
    const insertWorksheetRow = db
      .insert(worksheet)
      .values({
        id: newWorksheetId,
        title: copyTitle(source.title),
        userId: source.userId,
        unitId: source.unitId,
        position,
        isPublished: false,
      })
      .returning();
    const statements: [typeof insertWorksheetRow, ...BatchItem<"sqlite">[]] = [
      insertWorksheetRow,
    ];

    // One question binds 6 parameters, one option 5, and one slot 7. Split
    // the bulk inserts so every statement binds at most 100 parameters.
    const maxQuestionsPerInsert = Math.floor(100 / 6);
    for (let index = 0; index < newQuestions.length; index += maxQuestionsPerInsert) {
      statements.push(
        db
          .insert(question)
          .values(newQuestions.slice(index, index + maxQuestionsPerInsert)),
      );
    }
    const maxOptionsPerInsert = Math.floor(100 / 5);
    for (let index = 0; index < newOptions.length; index += maxOptionsPerInsert) {
      statements.push(
        db
          .insert(questionOption)
          .values(newOptions.slice(index, index + maxOptionsPerInsert)),
      );
    }
    const maxSlotsPerInsert = Math.floor(100 / 7);
    for (let index = 0; index < newSlots.length; index += maxSlotsPerInsert) {
      statements.push(
        db
          .insert(questionAnswerSlot)
          .values(newSlots.slice(index, index + maxSlotsPerInsert)),
      );
    }
    return statements;
  };

  if (source.unitId === null) {
    const [worksheetRows] = await db.batch(insertCopy(null));
    return worksheetRows[0];
  }
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const position =
      (await findMaxActiveWorksheetPosition(db, source.unitId)) + 1;
    try {
      const [worksheetRows] = await db.batch(insertCopy(position));
      return worksheetRows[0];
    } catch (error) {
      lastError = error;
      if (!isWorksheetPositionConflict(error)) {
        throw error;
      }
    }
  }
  throw lastError;
}

export type SwapWorksheetPositionsInput = {
  unitId: string;
  targetId: string;
  targetPosition: number;
  adjacentId: string;
  adjacentPosition: number;
  temporaryPosition: number;
};

// Swap two active worksheets of one unit through a temporary position.
export async function swapWorksheetPositions(
  db: Db,
  input: SwapWorksheetPositionsInput,
): Promise<WorksheetRow | undefined> {
  const now = new Date();
  const move = (
    id: string,
    fromPosition: number,
    toPosition: number,
    guard?: SQL,
  ) =>
    db
      .update(worksheet)
      .set({ position: toPosition, updatedAt: now })
      .where(
        and(
          eq(worksheet.id, id),
          eq(worksheet.unitId, input.unitId),
          eq(worksheet.position, fromPosition),
          isNull(worksheet.deletedAt),
          guard,
        ),
      )
      .returning();

  const adjacentStillActive = sql`exists (
    select 1 from worksheet as adjacent
    where adjacent.id = ${input.adjacentId}
      and adjacent.unit_id = ${input.unitId}
      and adjacent.position = ${input.adjacentPosition}
      and adjacent.deleted_at is null
  )`;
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
  const targetRows = results[2] as WorksheetRow[];
  return targetRows[0];
}
