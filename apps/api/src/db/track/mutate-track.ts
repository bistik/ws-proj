/**
 * INSERT and UPDATE queries for the track table. The UPDATE queries
 * filter by owner and by deleted_at inside the SQL statement, so they
 * return undefined for a missing, soft-deleted, or foreign row.
 */

import { and, eq, isNull, ne, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { track, trackAssignment, unit } from "../schema";
import type { Db } from "../db";
import type { TrackRow } from "./get-track";

export type InsertTrackInput = {
  id: string;
  title: string;
  userId: string;
};

// Insert one track. Return the stored row.
export async function insertTrack(
  db: Db,
  input: InsertTrackInput,
): Promise<TrackRow> {
  const [row] = await db.insert(track).values(input).returning();
  return row;
}

export type UpdateTrackInput = {
  id: string;
  userId: string;
  title?: string;
  isPrimary?: boolean;
};

// Update one active track of one owner. Setting isPrimary to true
// unsets the previous primary track of the user in the same D1 batch,
// so one user never has two primary tracks.
export async function updateTrack(
  db: Db,
  input: UpdateTrackInput,
): Promise<TrackRow | undefined> {
  const set: { title?: string; isPrimary?: boolean; updatedAt: Date } = {
    updatedAt: new Date(),
  };
  if (input.title !== undefined) {
    set.title = input.title;
  }
  if (input.isPrimary !== undefined) {
    set.isPrimary = input.isPrimary;
  }

  const update = db
    .update(track)
    .set(set)
    .where(
      and(
        eq(track.id, input.id),
        eq(track.userId, input.userId),
        isNull(track.deletedAt),
      ),
    )
    .returning();

  if (input.isPrimary !== true) {
    const [row] = await update;
    return row;
  }

  // Unset every other active primary track of the user first, or the
  // partial unique index rejects the update.
  const unset = db
    .update(track)
    .set({ isPrimary: false, updatedAt: new Date() })
    .where(
      and(
        eq(track.userId, input.userId),
        eq(track.isPrimary, true),
        ne(track.id, input.id),
        isNull(track.deletedAt),
      ),
    );
  // Drizzle types a filtered UPDATE as an Omit of the builder, so the
  // cast to the batch tuple type is required.
  const statements = [
    unset,
    update,
  ] as unknown as [typeof unset, typeof update, ...BatchItem<"sqlite">[]];
  // The second statement is the track update with RETURNING.
  const [, trackRows] = await db.batch(statements);
  return trackRows[0];
}

export type SoftDeleteTrackInput = {
  id: string;
  userId: string;
};

// Soft delete one active track of one owner. The same D1 batch
// detaches the active units of the track and soft-deletes its active
// assignments.
export async function softDeleteTrack(
  db: Db,
  input: SoftDeleteTrackInput,
): Promise<TrackRow | undefined> {
  const remove = db
    .update(track)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(track.id, input.id),
        eq(track.userId, input.userId),
        isNull(track.deletedAt),
      ),
    )
    .returning();
  // The owner guard keeps the detach to the units of the requesting
  // user, even when the remove statement changes no row.
  const detach = db
    .update(unit)
    .set({ trackId: null, trackPosition: null, updatedAt: new Date() })
    .where(
      and(
        eq(unit.trackId, input.id),
        eq(unit.userId, input.userId),
        isNull(unit.deletedAt),
      ),
    );
  // The owner guard keeps the assignment delete to the assignments of
  // the requesting user, even when the remove statement changes no row.
  const removeAssignments = db
    .update(trackAssignment)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(trackAssignment.trackId, input.id),
        eq(trackAssignment.userId, input.userId),
        isNull(trackAssignment.deletedAt),
      ),
    );
  // Drizzle types a filtered UPDATE as an Omit of the builder, so the
  // cast to the batch tuple type is required.
  const statements = [
    remove,
    detach,
    removeAssignments,
  ] as unknown as [
    typeof remove,
    typeof detach,
    typeof removeAssignments,
    ...BatchItem<"sqlite">[],
  ];
  const [trackRows] = await db.batch(statements);
  return trackRows[0];
}

export type LinkTrackUnitInput = {
  trackId: string;
  unitId: string;
};

// One unit row of a link result, in the API response shape.
export type LinkedUnitRow = {
  id: string;
  title: string;
  trackPosition: number;
};

// Link one unit to one track. The UPDATE computes the new position
// with a subquery. A concurrent link of the same unit changes no row.
// Concurrent links to different units can still take the same position.
export async function linkTrackUnit(
  db: Db,
  input: LinkTrackUnitInput,
): Promise<LinkedUnitRow | undefined> {
  // The position is the highest active position of the track plus
  // one, read inside the same statement that writes it.
  const nextPosition = sql`coalesce((select max(${unit.trackPosition}) from ${unit} where ${unit.trackId} = ${input.trackId} and ${unit.deletedAt} is null), 0) + 1`;

  const [row] = await db
    .update(unit)
    .set({
      trackId: input.trackId,
      trackPosition: nextPosition,
      updatedAt: new Date(),
    })
    .where(and(eq(unit.id, input.unitId), isNull(unit.trackId)))
    .returning({
      id: unit.id,
      title: unit.title,
      trackPosition: unit.trackPosition,
    });
  // A linked unit always has a position.
  return row ? { ...row, trackPosition: row.trackPosition as number } : undefined;
}

export type UnlinkTrackUnitInput = {
  trackId: string;
  unitId: string;
};

// Remove one unit from one track. The unit keeps living without a
// track link. Return undefined when the unit is not in the track.
export async function unlinkTrackUnit(
  db: Db,
  input: UnlinkTrackUnitInput,
): Promise<{ id: string } | undefined> {
  const [row] = await db
    .update(unit)
    .set({ trackId: null, trackPosition: null, updatedAt: new Date() })
    .where(and(eq(unit.id, input.unitId), eq(unit.trackId, input.trackId)))
    .returning({ id: unit.id });
  return row;
}

export type ReorderTrackUnitsInput = {
  trackId: string;
  unitIds: string[];
};

// Store the new order of the units of one track. The positions run
// from 1 to n, in the array order. A unit id that is not in the track
// changes no row.
export async function reorderTrackUnits(
  db: Db,
  input: ReorderTrackUnitsInput,
): Promise<void> {
  if (input.unitIds.length === 0) {
    return;
  }
  const statements = input.unitIds.map((unitId, index) =>
    db
      .update(unit)
      .set({ trackPosition: index + 1, updatedAt: new Date() })
      .where(and(eq(unit.id, unitId), eq(unit.trackId, input.trackId))),
  );
  const [first] = statements;
  // Drizzle types a filtered UPDATE as an Omit of the builder, so the
  // cast to the batch tuple type is required.
  await db.batch(
    statements as unknown as [typeof first, ...BatchItem<"sqlite">[]],
  );
}
