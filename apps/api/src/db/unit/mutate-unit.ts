/**
 * INSERT and UPDATE queries for the unit table.
 *
 * The UPDATE queries filter by owner and by deleted_at inside the SQL
 * statement. So no other request can change a row between the check
 * and the update. They return undefined when the row is missing,
 * soft-deleted, or owned by another user.
 */

import { and, eq, isNull } from "drizzle-orm";
import { unit } from "../schema";
import type { Db } from "../db";
import type { UnitRow } from "./get-unit";

export type InsertUnitInput = {
  id: string;
  title: string;
  userId: string;
};

// Insert one unit. Return the stored row.
export async function insertUnit(
  db: Db,
  input: InsertUnitInput,
): Promise<UnitRow> {
  const [row] = await db.insert(unit).values(input).returning();
  return row;
}

export type UpdateUnitInput = {
  id: string;
  userId: string;
  title: string;
};

// Update the title of one active unit of one owner. The title is the
// only mutable field, so the input requires it.
export async function updateUnit(
  db: Db,
  input: UpdateUnitInput,
): Promise<UnitRow | undefined> {
  const [row] = await db
    .update(unit)
    .set({ title: input.title, updatedAt: new Date() })
    .where(
      and(
        eq(unit.id, input.id),
        eq(unit.userId, input.userId),
        isNull(unit.deletedAt),
      ),
    )
    .returning();
  return row;
}

export type SoftDeleteUnitInput = {
  id: string;
  userId: string;
};

// Soft delete one active unit of one owner. The row stays in the
// database and the worksheets keep their unit_id link, so a future
// restore stays possible.
export async function softDeleteUnit(
  db: Db,
  input: SoftDeleteUnitInput,
): Promise<UnitRow | undefined> {
  const [row] = await db
    .update(unit)
    .set({ deletedAt: new Date() })
    .where(
      and(
        eq(unit.id, input.id),
        eq(unit.userId, input.userId),
        isNull(unit.deletedAt),
      ),
    )
    .returning();
  return row;
}
