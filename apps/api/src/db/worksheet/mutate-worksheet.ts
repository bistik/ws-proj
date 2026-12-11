/**
 * INSERT and UPDATE queries for the worksheet table.
 *
 * The UPDATE queries filter by owner and by deleted_at inside the SQL
 * statement. So no other request can change a row between the check
 * and the update. They return undefined when the row is missing,
 * soft-deleted, or owned by another user.
 */

import { and, eq, isNull } from "drizzle-orm";
import { worksheet } from "../schema";
import type { Db } from "../db";
import type { WorksheetRow } from "./get-worksheet";

export type InsertWorksheetInput = {
  id: string;
  title: string;
  userId: string;
  // Unit of the worksheet. Null means it belongs to no unit.
  unitId: string | null;
};

// Insert one worksheet. Return the stored row.
export async function insertWorksheet(
  db: Db,
  input: InsertWorksheetInput,
): Promise<WorksheetRow> {
  const [row] = await db.insert(worksheet).values(input).returning();
  return row;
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
  }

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
