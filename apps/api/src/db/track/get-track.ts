/**
 * SELECT queries for the track table. Every query filters by owner.
 * Soft-deleted rows and foreign rows are never returned.
 */

import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { track, unit } from "../schema";
import type { Db } from "../db";

// One row of the track table.
export type TrackRow = typeof track.$inferSelect;

// Load one active track by id for the given owner. Return undefined
// when it does not exist, is soft-deleted, or belongs to another user.
export async function findActiveTrack(
  db: Db,
  id: string,
  userId: string,
): Promise<TrackRow | undefined> {
  const [row] = await db
    .select()
    .from(track)
    .where(
      and(eq(track.id, id), eq(track.userId, userId), isNull(track.deletedAt)),
    )
    .limit(1);
  return row;
}

export type ListOptions = {
  page: number;
  limit: number;
  order: "asc" | "desc";
};

// One row of the list query. unitCount comes from the left join
// on unit.
export type TrackListRow = TrackRow & { unitCount: number };

// List one page of active tracks of one user, with the count of the
// active units linked to each track. Also count the tracks that
// pass the same filter.
export async function listActiveTracks(
  db: Db,
  userId: string,
  options: ListOptions,
): Promise<{ rows: TrackListRow[]; total: number }> {
  const active = and(eq(track.userId, userId), isNull(track.deletedAt));

  // COUNT never returns null. A track without a unit stays in the
  // list with a count of 0, because this is a left join.
  const unitCount = sql<number>`count(${unit.id})`;

  // Only active units count. Soft-deleted units do not.
  const linkedUnits = and(
    eq(unit.trackId, track.id),
    isNull(unit.deletedAt),
  );

  // created_at has second precision. Add rowid as a tiebreaker so rows
  // created in the same second keep their insertion order.
  const orderBy =
    options.order === "asc"
      ? [asc(track.createdAt), sql`track.rowid asc`]
      : [desc(track.createdAt), sql`track.rowid desc`];

  const [groups, [countRow]] = await Promise.all([
    db
      .select({ track: track, unitCount: unitCount })
      .from(track)
      .leftJoin(unit, linkedUnits)
      .where(active)
      .groupBy(track.id)
      .orderBy(...orderBy)
      .limit(options.limit)
      .offset((options.page - 1) * options.limit),
    db.select({ count: sql<number>`count(*)` }).from(track).where(active),
  ]);

  const rows: TrackListRow[] = groups.map((group) => ({
    ...group.track,
    unitCount: Number(group.unitCount),
  }));

  return { rows, total: Number(countRow?.count ?? 0) };
}

// One row of the track units list, in the API response shape.
export type TrackUnitRow = {
  id: string;
  title: string;
  trackPosition: number;
};

// List the active units of one track of one owner, ordered by
// track_position. The add order defines the positions.
export async function listTrackUnits(
  db: Db,
  trackId: string,
  userId: string,
): Promise<TrackUnitRow[]> {
  const rows = await db
    .select({
      id: unit.id,
      title: unit.title,
      trackPosition: unit.trackPosition,
    })
    .from(unit)
    .where(
      and(
        eq(unit.trackId, trackId),
        eq(unit.userId, userId),
        isNull(unit.deletedAt),
      ),
    )
    .orderBy(asc(unit.trackPosition));
  // A linked unit always has a position.
  return rows.map((row) => ({ ...row, trackPosition: row.trackPosition as number }));
}
