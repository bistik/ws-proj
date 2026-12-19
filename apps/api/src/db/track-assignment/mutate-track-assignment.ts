/**
 * INSERT and UPDATE queries for the track_assignment table. The writes
 * filter by owner and by deleted_at inside the SQL statement.
 */

import { and, eq, isNull, ne, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { trackAssignment } from "../schema";
import type { Db } from "../db";
import type { TrackAssignmentRow } from "./get-track-assignment";

type InsertTrackAssignmentInput = {
  id: string;
  userId: string;
  trackId: string;
  isActive: boolean;
};

// Insert one assignment. An active assignment unsets the previous
// active assignment of the user in the same D1 batch.
export async function insertTrackAssignment(
  db: Db,
  input: InsertTrackAssignmentInput,
): Promise<TrackAssignmentRow> {
  const insert = db.insert(trackAssignment).values(input).returning();
  if (!input.isActive) {
    const [row] = await insert;
    return row;
  }

  const unset = db
    .update(trackAssignment)
    .set({ isActive: false, updatedAt: new Date() })
    .where(
      and(
        eq(trackAssignment.userId, input.userId),
        eq(trackAssignment.isActive, true),
        isNull(trackAssignment.deletedAt),
      ),
    );
  // Drizzle types a filtered UPDATE as an Omit of the builder, so the
  // cast to the batch tuple type is required.
  const statements = [
    unset,
    insert,
  ] as unknown as [typeof unset, typeof insert, ...BatchItem<"sqlite">[]];
  const [, rows] = await db.batch(statements);
  return rows[0];
}

type UpdateTrackAssignmentInput = {
  id: string;
  userId: string;
  isActive: boolean;
};

// Update one active assignment of one owner. Setting isActive to true
// unsets the previous active assignment in the same D1 batch.
export async function updateTrackAssignment(
  db: Db,
  input: UpdateTrackAssignmentInput,
): Promise<TrackAssignmentRow | undefined> {
  const update = db
    .update(trackAssignment)
    .set({ isActive: input.isActive, updatedAt: new Date() })
    .where(
      and(
        eq(trackAssignment.id, input.id),
        eq(trackAssignment.userId, input.userId),
        isNull(trackAssignment.deletedAt),
      ),
    )
    .returning();

  if (!input.isActive) {
    const [row] = await update;
    return row;
  }

  // Unset every other active assignment of the user first, or the
  // partial unique index rejects the update. The guard keeps the unset
  // from running when a concurrent delete removed the target row.
  const targetExists = sql`exists (select 1 from track_assignment where track_assignment.id = ${input.id} and track_assignment.user_id = ${input.userId} and track_assignment.deleted_at is null)`;
  const unset = db
    .update(trackAssignment)
    .set({ isActive: false, updatedAt: new Date() })
    .where(
      and(
        eq(trackAssignment.userId, input.userId),
        eq(trackAssignment.isActive, true),
        ne(trackAssignment.id, input.id),
        isNull(trackAssignment.deletedAt),
        targetExists,
      ),
    );
  // Drizzle types a filtered UPDATE as an Omit of the builder, so the
  // cast to the batch tuple type is required.
  const statements = [
    unset,
    update,
  ] as unknown as [typeof unset, typeof update, ...BatchItem<"sqlite">[]];
  const [, rows] = await db.batch(statements);
  return rows[0];
}

type SoftDeleteTrackAssignmentFromTrackInput = {
  id: string;
  trackId: string;
};

// Soft delete one non-deleted assignment of one track.
export async function softDeleteTrackAssignmentFromTrack(
  db: Db,
  input: SoftDeleteTrackAssignmentFromTrackInput,
): Promise<TrackAssignmentRow | undefined> {
  const [row] = await db
    .update(trackAssignment)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(trackAssignment.id, input.id),
        eq(trackAssignment.trackId, input.trackId),
        isNull(trackAssignment.deletedAt),
      ),
    )
    .returning();
  return row;
}

type SoftDeleteTrackAssignmentInput = {
  id: string;
  userId: string;
};

// Soft delete one active assignment of one owner.
export async function softDeleteTrackAssignment(
  db: Db,
  input: SoftDeleteTrackAssignmentInput,
): Promise<TrackAssignmentRow | undefined> {
  const [row] = await db
    .update(trackAssignment)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(trackAssignment.id, input.id),
        eq(trackAssignment.userId, input.userId),
        isNull(trackAssignment.deletedAt),
      ),
    )
    .returning();
  return row;
}
