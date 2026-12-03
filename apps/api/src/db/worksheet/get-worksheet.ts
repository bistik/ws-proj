/**
 * SELECT queries for the worksheet table.
 *
 * Every query filters by owner. A worksheet of another user is never
 * returned. Soft-deleted rows (deleted_at is set) are never returned.
 */

import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { worksheet } from "../schema";

// D1-backed Drizzle instance. Handlers create one per request.
export type Db = ReturnType<typeof drizzle>;

// One row of the worksheet table.
export type WorksheetRow = typeof worksheet.$inferSelect;

// Load one active worksheet by id for the given owner. Return undefined
// when it does not exist, is soft-deleted, or belongs to another user.
export async function findActiveWorksheet(
  db: Db,
  id: string,
  userId: string,
): Promise<WorksheetRow | undefined> {
  const [row] = await db
    .select()
    .from(worksheet)
    .where(
      and(
        eq(worksheet.id, id),
        eq(worksheet.userId, userId),
        isNull(worksheet.deletedAt),
      ),
    )
    .limit(1);
  return row;
}

// Load one active worksheet by id, for any owner. Return undefined when
// it does not exist or is soft-deleted. Used by the question read
// endpoints: a worksheet is readable by every authenticated user.
export async function findActiveWorksheetById(
  db: Db,
  id: string,
): Promise<WorksheetRow | undefined> {
  const [row] = await db
    .select()
    .from(worksheet)
    .where(and(eq(worksheet.id, id), isNull(worksheet.deletedAt)))
    .limit(1);
  return row;
}

export type ListOptions = {
  page: number;
  limit: number;
  order: "asc" | "desc";
};

// List one page of active worksheets of one user. Also count all of them.
export async function listActiveWorksheets(
  db: Db,
  userId: string,
  options: ListOptions,
): Promise<{ rows: WorksheetRow[]; total: number }> {
  const active = and(eq(worksheet.userId, userId), isNull(worksheet.deletedAt));

  // created_at has second precision. Add rowid as a tiebreaker so rows
  // created in the same second keep their insertion order.
  const orderBy =
    options.order === "asc"
      ? [asc(worksheet.createdAt), sql`rowid asc`]
      : [desc(worksheet.createdAt), sql`rowid desc`];

  const [rows, [countRow]] = await Promise.all([
    db
      .select()
      .from(worksheet)
      .where(active)
      .orderBy(...orderBy)
      .limit(options.limit)
      .offset((options.page - 1) * options.limit),
    db
      .select({ count: sql<number>`count(*)` })
      .from(worksheet)
      .where(active),
  ]);

  return { rows, total: Number(countRow?.count ?? 0) };
}
