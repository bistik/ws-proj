/**
 * INSERT and UPDATE queries for the unit table.
 *
 * The UPDATE queries filter by owner and by deleted_at inside the SQL
 * statement. So no other request can change a row between the check
 * and the update. They return undefined when the row is missing,
 * soft-deleted, or owned by another user.
 */

import { and, eq, isNull, sql, type SQL } from "drizzle-orm";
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
  title?: string;
  // Null removes the track link. Undefined changes nothing.
  trackId?: string | null;
};

// Update the title and track of one active unit of one owner. A new
// track appends the unit to the end of that track.
export async function updateUnit(
  db: Db,
  input: UpdateUnitInput,
): Promise<UnitRow | undefined> {
  const patch: {
    updatedAt: Date;
    title?: string;
    trackId?: string | null;
    trackPosition?: number | null | SQL;
  } = { updatedAt: new Date() };
  if (input.title !== undefined) {
    patch.title = input.title;
  }
  if (input.trackId !== undefined) {
    if (input.trackId === null) {
      patch.trackId = null;
      patch.trackPosition = null;
    } else {
      patch.trackId = input.trackId;
      // Keep the position when the track is unchanged.
      patch.trackPosition = sql`case when ${unit.trackId} = ${input.trackId} then ${unit.trackPosition} else coalesce((select max(${unit.trackPosition}) from ${unit} where ${unit.trackId} = ${input.trackId} and ${unit.deletedAt} is null), 0) + 1 end`;
    }
  }

  const [row] = await db
    .update(unit)
    .set(patch)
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
