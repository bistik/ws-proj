/**
 * INSERT and UPDATE queries for the track_assignment table. The writes
 * filter by owner and by deleted_at inside the SQL statement.
 */

import { and, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { notification, trackAssignment } from "../schema";
import type { Db } from "../db";
import type { TrackAssignmentRow } from "./get-track-assignment";

type InsertTrackAssignmentInput = {
  id: string;
  userId: string;
  trackId: string;
};

// Insert one accepted assignment as the current track. Clear the
// previous current assignment of the user in the same D1 batch.
export async function insertTrackAssignment(
  db: Db,
  input: InsertTrackAssignmentInput,
): Promise<TrackAssignmentRow> {
  const now = new Date();
  const insert = db
    .insert(trackAssignment)
    .values({ ...input, isActive: true, acceptedAt: now })
    .returning();

  const unset = db
    .update(trackAssignment)
    .set({ isActive: false, updatedAt: now })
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

type InsertPendingTrackAssignmentInput = {
  id: string;
  notificationId: string;
  userId: string;
  trackId: string;
  actorId: string;
};

// Insert one pending shared assignment and its notification in one batch.
export async function insertPendingTrackAssignment(
  db: Db,
  input: InsertPendingTrackAssignmentInput,
): Promise<TrackAssignmentRow> {
  const assignmentInsert = db
    .insert(trackAssignment)
    .values({
      id: input.id,
      userId: input.userId,
      trackId: input.trackId,
      isActive: false,
      acceptedAt: null,
    })
    .returning();
  const notificationInsert = db.insert(notification).values({
    id: input.notificationId,
    userId: input.userId,
    actorId: input.actorId,
    type: "track_share_request",
    entityId: input.id,
  });
  const [rows] = await db.batch([assignmentInsert, notificationInsert]);
  return rows[0];
}

type UpdateTrackAssignmentInput = {
  id: string;
  userId: string;
  isActive: boolean;
};

// Update one non-deleted assignment of one owner. Setting isActive to
// true selects one accepted row as current and clears the previous
// current row in the same D1 batch.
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
        input.isActive ? isNotNull(trackAssignment.acceptedAt) : undefined,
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
  // from running when a concurrent delete removed the target row or the
  // target is pending.
  const targetExists = sql`exists (select 1 from track_assignment where track_assignment.id = ${input.id} and track_assignment.user_id = ${input.userId} and track_assignment.accepted_at is not null and track_assignment.deleted_at is null)`;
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

type AcceptTrackAssignmentInput = {
  id: string;
  userId: string;
  trackOwnerId: string;
  notificationId: string;
  acceptedAt: Date;
};

// Accept one pending assignment of one target user. Set accepted_at,
// make it current, and mark the request notification read. Create one
// result notification for the track owner.
export async function acceptTrackAssignment(
  db: Db,
  input: AcceptTrackAssignmentInput,
): Promise<TrackAssignmentRow | undefined> {
  const update = db
    .update(trackAssignment)
    .set({
      isActive: true,
      acceptedAt: input.acceptedAt,
      updatedAt: input.acceptedAt,
    })
    .where(
      and(
        eq(trackAssignment.id, input.id),
        eq(trackAssignment.userId, input.userId),
        isNull(trackAssignment.acceptedAt),
        isNull(trackAssignment.deletedAt),
      ),
    )
    .returning();

  // Unset every other active assignment of the user first, or the
  // partial unique index rejects the update. The guard keeps the unset
  // from running when the target row is not pending.
  const targetExists = sql`exists (select 1 from track_assignment where track_assignment.id = ${input.id} and track_assignment.user_id = ${input.userId} and track_assignment.accepted_at is null and track_assignment.deleted_at is null)`;
  const unset = db
    .update(trackAssignment)
    .set({ isActive: false, updatedAt: input.acceptedAt })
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
  const row = rows[0];
  if (!row) {
    return undefined;
  }
  await db.batch([
    db
      .update(notification)
      .set({ readAt: input.acceptedAt })
      .where(
        and(
          eq(notification.userId, input.userId),
          eq(notification.entityId, input.id),
          eq(notification.type, "track_share_request"),
          isNull(notification.readAt),
        ),
      ),
    db.insert(notification).values({
      id: input.notificationId,
      userId: input.trackOwnerId,
      actorId: input.userId,
      type: "track_share_request_accepted",
      entityId: input.id,
    }),
  ]);
  return row;
}

type DeclineTrackAssignmentInput = {
  id: string;
  userId: string;
  trackOwnerId: string;
  notificationId: string;
};

// Soft delete one pending assignment of one target user. Mark the
// request notification read and create one result notification for the
// track owner.
export async function declineTrackAssignment(
  db: Db,
  input: DeclineTrackAssignmentInput,
): Promise<TrackAssignmentRow | undefined> {
  const now = new Date();
  const [row] = await db
    .update(trackAssignment)
    .set({ deletedAt: now, updatedAt: now, isActive: false })
    .where(
      and(
        eq(trackAssignment.id, input.id),
        eq(trackAssignment.userId, input.userId),
        isNull(trackAssignment.acceptedAt),
        isNull(trackAssignment.deletedAt),
      ),
    )
    .returning();
  if (!row) {
    return undefined;
  }
  await db.batch([
    db
      .update(notification)
      .set({ readAt: now })
      .where(
        and(
          eq(notification.userId, input.userId),
          eq(notification.entityId, input.id),
          eq(notification.type, "track_share_request"),
          isNull(notification.readAt),
        ),
      ),
    db.insert(notification).values({
      id: input.notificationId,
      userId: input.trackOwnerId,
      actorId: input.userId,
      type: "track_share_request_declined",
      entityId: input.id,
    }),
  ]);
  return row;
}

type SoftDeleteTrackAssignmentFromTrackInput = {
  id: string;
  trackId: string;
};

// Soft delete one non-deleted assignment of one track. Mark the request
// notification of the target user read and create no result notification.
export async function softDeleteTrackAssignmentFromTrack(
  db: Db,
  input: SoftDeleteTrackAssignmentFromTrackInput,
): Promise<TrackAssignmentRow | undefined> {
  const now = new Date();
  const [row] = await db
    .update(trackAssignment)
    .set({ deletedAt: now, updatedAt: now, isActive: false })
    .where(
      and(
        eq(trackAssignment.id, input.id),
        eq(trackAssignment.trackId, input.trackId),
        isNull(trackAssignment.deletedAt),
      ),
    )
    .returning();
  if (!row) {
    return undefined;
  }
  await db
    .update(notification)
    .set({ readAt: now })
    .where(
      and(
        eq(notification.userId, row.userId),
        eq(notification.entityId, row.id),
        eq(notification.type, "track_share_request"),
        isNull(notification.readAt),
      ),
    );
  return row;
}

type SoftDeleteTrackAssignmentInput = {
  id: string;
  userId: string;
};

// Soft delete one non-deleted assignment of one owner. Mark the request
// notification read and create no result notification.
export async function softDeleteTrackAssignment(
  db: Db,
  input: SoftDeleteTrackAssignmentInput,
): Promise<TrackAssignmentRow | undefined> {
  const now = new Date();
  const [row] = await db
    .update(trackAssignment)
    .set({ deletedAt: now, updatedAt: now, isActive: false })
    .where(
      and(
        eq(trackAssignment.id, input.id),
        eq(trackAssignment.userId, input.userId),
        isNull(trackAssignment.deletedAt),
      ),
    )
    .returning();
  if (!row) {
    return undefined;
  }
  await db
    .update(notification)
    .set({ readAt: now })
    .where(
      and(
        eq(notification.userId, row.userId),
        eq(notification.entityId, row.id),
        eq(notification.type, "track_share_request"),
        isNull(notification.readAt),
      ),
    );
  return row;
}
