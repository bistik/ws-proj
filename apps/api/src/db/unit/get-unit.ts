/**
 * SELECT queries for the unit table.
 *
 * Every query filters by owner. A unit of another user is never
 * returned. Soft-deleted rows (deleted_at is set) are never returned.
 * The list also counts the active worksheets linked to each unit.
 */

import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { track, unit, worksheet } from "../schema";
import type { Db } from "../db";

// One row of the unit table.
export type UnitRow = typeof unit.$inferSelect;

// Load one active unit by id for the given owner. Return undefined
// when it does not exist, is soft-deleted, or belongs to another user.
export async function findActiveUnit(
  db: Db,
  id: string,
  userId: string,
): Promise<UnitRow | undefined> {
  const [row] = await db
    .select()
    .from(unit)
    .where(
      and(eq(unit.id, id), eq(unit.userId, userId), isNull(unit.deletedAt)),
    )
    .limit(1);
  return row;
}

// One unit row of the detail query. trackTitle comes from the left
// join on the active track of the unit.
export type UnitDetailRow = UnitRow & { trackTitle: string | null };

// Load one active unit with the title of its active track. The left
// join keeps a unit without an active track.
export async function findActiveUnitWithTrack(
  db: Db,
  id: string,
  userId: string,
): Promise<UnitDetailRow | undefined> {
  const [row] = await db
    .select({ unit: unit, trackTitle: track.title })
    .from(unit)
    .leftJoin(
      track,
      and(eq(track.id, unit.trackId), isNull(track.deletedAt)),
    )
    .where(
      and(eq(unit.id, id), eq(unit.userId, userId), isNull(unit.deletedAt)),
    )
    .limit(1);
  if (!row) {
    return undefined;
  }
  return { ...row.unit, trackTitle: row.trackTitle ?? null };
}

export type ListOptions = {
  page: number;
  limit: number;
  order: "asc" | "desc";
};

// One row of the list query. worksheetCount comes from the left join
// on worksheet.
export type UnitListRow = UnitRow & { worksheetCount: number };

// List one page of active units of one user, with the count of the
// active worksheets linked to each unit. Also count the units that
// pass the same filter.
export async function listActiveUnits(
  db: Db,
  userId: string,
  options: ListOptions,
): Promise<{ rows: UnitListRow[]; total: number }> {
  const active = and(eq(unit.userId, userId), isNull(unit.deletedAt));

  // COUNT never returns null. A unit without a worksheet stays in the
  // list with a count of 0, because this is a left join.
  const worksheetCount = sql<number>`count(${worksheet.id})`;

  // Only active worksheets count. Soft-deleted worksheets do not.
  const linkedWorksheets = and(
    eq(worksheet.unitId, unit.id),
    isNull(worksheet.deletedAt),
  );

  // created_at has second precision. Add rowid as a tiebreaker so rows
  // created in the same second keep their insertion order.
  const orderBy =
    options.order === "asc"
      ? [asc(unit.createdAt), sql`unit.rowid asc`]
      : [desc(unit.createdAt), sql`unit.rowid desc`];

  const [groups, [countRow]] = await Promise.all([
    db
      .select({ unit: unit, worksheetCount: worksheetCount })
      .from(unit)
      .leftJoin(worksheet, linkedWorksheets)
      .where(active)
      .groupBy(unit.id)
      .orderBy(...orderBy)
      .limit(options.limit)
      .offset((options.page - 1) * options.limit),
    db.select({ count: sql<number>`count(*)` }).from(unit).where(active),
  ]);

  const rows: UnitListRow[] = groups.map((group) => ({
    ...group.unit,
    worksheetCount: Number(group.worksheetCount),
  }));

  return { rows, total: Number(countRow?.count ?? 0) };
}
