/**
 * SELECT queries for the shared badge table.
 *
 * Badges are shared between all admins, so no query filters by a creator.
 * Soft-deleted rows (deleted_at is set) are never returned.
 */

import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { badge } from "../schema";
import type { Db } from "../db";

// One row of the badge table.
export type BadgeRow = typeof badge.$inferSelect;

// Load one active badge by id. Return undefined when it does not exist
// or is soft-deleted.
export async function findActiveBadge(
  db: Db,
  id: string,
): Promise<BadgeRow | undefined> {
  const [row] = await db
    .select()
    .from(badge)
    .where(and(eq(badge.id, id), isNull(badge.deletedAt)))
    .limit(1);
  return row;
}

export type ListOptions = {
  page: number;
  limit: number;
  order: "asc" | "desc";
};

// List one page of all active shared badges. Also count the badges that
// pass the same filter.
export async function listActiveBadges(
  db: Db,
  options: ListOptions,
): Promise<{ rows: BadgeRow[]; total: number }> {
  const active = isNull(badge.deletedAt);

  // created_at has second precision. Add rowid as a tiebreaker so rows
  // created in the same second keep their insertion order.
  const orderBy =
    options.order === "asc"
      ? [asc(badge.createdAt), sql`badge.rowid asc`]
      : [desc(badge.createdAt), sql`badge.rowid desc`];

  const [rows, [countRow]] = await Promise.all([
    db
      .select()
      .from(badge)
      .where(active)
      .orderBy(...orderBy)
      .limit(options.limit)
      .offset((options.page - 1) * options.limit),
    db.select({ count: sql<number>`count(*)` }).from(badge).where(active),
  ]);

  return { rows, total: Number(countRow?.count ?? 0) };
}
