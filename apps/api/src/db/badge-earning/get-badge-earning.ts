/**
 * SELECT queries for the badge_earning table.
 *
 * Every query filters by user. An earn of another user is never
 * returned. There is no write function in this file: the API has no
 * write endpoint for earns.
 */

import { and, asc, desc, eq, sql } from "drizzle-orm";
import { badge, badgeEarning } from "../schema";
import type { Db } from "../db";

// One row of the badge_earning table.
export type BadgeEarningRow = typeof badgeEarning.$inferSelect;

// Options of the history list query.
export type HistoryOptions = {
  page: number;
  limit: number;
  order: "asc" | "desc";
  // Show only the earns of this badge when set.
  badgeId?: string;
};

// List one page of earns of one user, oldest or newest first. Also
// count the rows that pass the same filter.
export async function listBadgeEarnings(
  db: Db,
  userId: string,
  options: HistoryOptions,
): Promise<{ rows: BadgeEarningRow[]; total: number }> {
  const filter = options.badgeId
    ? and(
        eq(badgeEarning.userId, userId),
        eq(badgeEarning.badgeId, options.badgeId),
      )
    : eq(badgeEarning.userId, userId);

  // earned_at has second precision. Break order ties with the id so
  // the rows of one second keep a stable order.
  const orderBy =
    options.order === "asc"
      ? [asc(badgeEarning.earnedAt), asc(badgeEarning.id)]
      : [desc(badgeEarning.earnedAt), desc(badgeEarning.id)];

  const [rows, [countRow]] = await Promise.all([
    db
      .select()
      .from(badgeEarning)
      .where(filter)
      .orderBy(...orderBy)
      .limit(options.limit)
      .offset((options.page - 1) * options.limit),
    db
      .select({ count: sql<number>`count(*)` })
      .from(badgeEarning)
      .where(filter),
  ]);

  return { rows, total: Number(countRow?.count ?? 0) };
}

// One row of the summary query. The timestamps are unix seconds.
export type BadgeEarningSummaryRow = {
  id: string;
  title: string;
  url: string;
  count: number;
  firstEarnedAt: number;
  lastEarnedAt: number;
};

// Options of the summary query.
export type SummaryOptions = {
  page: number;
  limit: number;
  order: "asc" | "desc";
};

// Summarize the earns of one user: one row per badge with the count
// and the first and last earn time. The badge delete is soft, so a
// soft-deleted badge stays in the summary. Also count the distinct
// badges of the user.
export async function summarizeBadgeEarnings(
  db: Db,
  userId: string,
  options: SummaryOptions,
): Promise<{ rows: BadgeEarningSummaryRow[]; total: number }> {
  const filter = eq(badgeEarning.userId, userId);

  // asc lists the badge with the oldest last earn first, desc the
  // newest first. Break order ties with the badge id in the direction
  // of the order.
  const orderBy =
    options.order === "asc"
      ? [sql`max(${badgeEarning.earnedAt}) asc`, asc(badge.id)]
      : [sql`max(${badgeEarning.earnedAt}) desc`, desc(badge.id)];

  const [rows, [countRow]] = await Promise.all([
    db
      .select({
        id: badge.id,
        title: badge.title,
        url: badge.url,
        count: sql<number>`count(*)`,
        firstEarnedAt: sql<number>`min(${badgeEarning.earnedAt})`,
        lastEarnedAt: sql<number>`max(${badgeEarning.earnedAt})`,
      })
      .from(badgeEarning)
      .innerJoin(badge, eq(badge.id, badgeEarning.badgeId))
      .where(filter)
      .groupBy(badge.id, badge.title, badge.url)
      .orderBy(...orderBy)
      .limit(options.limit)
      .offset((options.page - 1) * options.limit),
    db
      .select({
        count: sql<number>`count(distinct ${badgeEarning.badgeId})`,
      })
      .from(badgeEarning)
      .where(filter),
  ]);

  return { rows, total: Number(countRow?.count ?? 0) };
}
