/**
 * SELECT queries for the track table. Every query uses an explicit
 * actor scope. Soft-deleted rows and out-of-scope rows are never returned.
 */

import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { track, unit, user } from "../schema";
import type { Db } from "../db";
import type { OwnerScope } from "../scope";

// One row of the track table.
export type TrackRow = typeof track.$inferSelect;

// Load one active track by id inside the actor scope. Return undefined
// when it does not exist, is soft-deleted, or is out of scope.
export async function findActiveTrack(
  db: Db,
  id: string,
  scope: OwnerScope,
): Promise<TrackRow | undefined> {
  const [row] = await db
    .select()
    .from(track)
    .where(
      and(
        eq(track.id, id),
        scope.allOwners ? undefined : eq(track.userId, scope.userId),
        isNull(track.deletedAt),
      ),
    )
    .limit(1);
  return row;
}

// Load the owner id of one active track, whatever the actor scope.
export async function findTrackOwnerId(
  db: Db,
  id: string,
): Promise<string | undefined> {
  const [row] = await db
    .select({ userId: track.userId })
    .from(track)
    .where(and(eq(track.id, id), isNull(track.deletedAt)))
    .limit(1);
  return row?.userId;
}

export type ListOptions = {
  page: number;
  limit: number;
  order: "asc" | "desc";
  // Keep only tracks of this owner. The actor scope still applies.
  userId?: string;
};

// One row of the list query. unitCount comes from the left join on
// unit. The owner fields come from the join on user.
export type TrackListRow = TrackRow & {
  unitCount: number;
  ownerName: string;
  ownerEmail: string;
};

// List one page of active tracks in the actor scope, with the count of
// the active units linked to each track and the owner fields. Also
// count the tracks that pass the same filter.
export async function listActiveTracks(
  db: Db,
  scope: OwnerScope,
  options: ListOptions,
): Promise<{ rows: TrackListRow[]; total: number }> {
  const active = and(
    scope.allOwners ? undefined : eq(track.userId, scope.userId),
    options.userId === undefined ? undefined : eq(track.userId, options.userId),
    isNull(track.deletedAt),
  );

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
      .select({
        track: track,
        unitCount: unitCount,
        ownerName: user.name,
        ownerEmail: user.email,
      })
      .from(track)
      .innerJoin(user, eq(user.id, track.userId))
      .leftJoin(unit, linkedUnits)
      .where(active)
      .groupBy(track.id, user.id)
      .orderBy(...orderBy)
      .limit(options.limit)
      .offset((options.page - 1) * options.limit),
    db.select({ count: sql<number>`count(*)` }).from(track).where(active),
  ]);

  const rows: TrackListRow[] = groups.map((group) => ({
    ...group.track,
    unitCount: Number(group.unitCount),
    ownerName: group.ownerName,
    ownerEmail: group.ownerEmail,
  }));

  return { rows, total: Number(countRow?.count ?? 0) };
}

// One row of the track units list, in the API response shape.
export type TrackUnitRow = {
  id: string;
  title: string;
  trackPosition: number;
};

// List the active units of one track, ordered by track_position. The
// caller checks the track scope first.
export async function listTrackUnits(
  db: Db,
  trackId: string,
): Promise<TrackUnitRow[]> {
  const rows = await db
    .select({
      id: unit.id,
      title: unit.title,
      trackPosition: unit.trackPosition,
    })
    .from(unit)
    .where(
      and(eq(unit.trackId, trackId), isNull(unit.deletedAt)),
    )
    .orderBy(asc(unit.trackPosition));
  // A linked unit always has a position.
  return rows.map((row) => ({ ...row, trackPosition: row.trackPosition as number }));
}
