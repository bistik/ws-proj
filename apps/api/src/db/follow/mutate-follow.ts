/**
 * INSERT, UPDATE, and DELETE queries for the follow table.
 */

import { and, eq, isNull, or } from "drizzle-orm";
import { follow, notification } from "../schema";
import type { Db } from "../db";
import { markRequestNotificationRead } from "../notification/mutate-notification";
import type { FollowRow } from "./get-follow";

type InsertFollowRequestInput = {
  followId: string;
  notificationId: string;
  requesterId: string;
  addresseeId: string;
};

// Insert one pending follow request and its notification in one batch.
export async function insertFollowRequest(
  db: Db,
  input: InsertFollowRequestInput,
): Promise<FollowRow> {
  const followInsert = db
    .insert(follow)
    .values({
      id: input.followId,
      requesterId: input.requesterId,
      addresseeId: input.addresseeId,
    })
    .returning();
  const notificationInsert = db.insert(notification).values({
    id: input.notificationId,
    userId: input.addresseeId,
    actorId: input.requesterId,
    type: "follow_request",
    entityId: input.followId,
  });
  const [rows] = await db.batch([followInsert, notificationInsert]);
  return rows[0];
}

type AcceptFollowRequestInput = {
  id: string;
  addresseeId: string;
  acceptedAt: Date;
  notificationId: string;
};

// Accept one pending request of one addressee. Mark the request
// notification read and create one result notification for the requester.
export async function acceptFollowRequest(
  db: Db,
  input: AcceptFollowRequestInput,
): Promise<FollowRow | undefined> {
  const [row] = await db
    .update(follow)
    .set({ acceptedAt: input.acceptedAt })
    .where(
      and(
        eq(follow.id, input.id),
        eq(follow.addresseeId, input.addresseeId),
        isNull(follow.acceptedAt),
      ),
    )
    .returning();
  if (!row) {
    return undefined;
  }
  await db.batch([
    markRequestNotificationRead(db, {
      userId: input.addresseeId,
      entityId: row.id,
      type: "follow_request",
      readAt: input.acceptedAt,
    }),
    db.insert(notification).values({
      id: input.notificationId,
      userId: row.requesterId,
      actorId: input.addresseeId,
      type: "follow_request_accepted",
      entityId: row.id,
    }),
  ]);
  return row;
}

type DeleteFollowForParticipantInput = {
  id: string;
  userId: string;
};

// Delete one pending or accepted follow as one of its two users. Mark
// the request notification read and notify the requester on a decline.
export async function deleteFollowForParticipant(
  db: Db,
  input: DeleteFollowForParticipantInput,
): Promise<FollowRow | undefined> {
  const [row] = await db
    .delete(follow)
    .where(
      and(
        eq(follow.id, input.id),
        or(
          eq(follow.requesterId, input.userId),
          eq(follow.addresseeId, input.userId),
        ),
      ),
    )
    .returning();
  if (!row) {
    return undefined;
  }
  const now = new Date();
  const markRead = markRequestNotificationRead(db, {
    userId: row.addresseeId,
    entityId: row.id,
    type: "follow_request",
    readAt: now,
  });
  if (!row.acceptedAt && row.addresseeId === input.userId) {
    await db.batch([
      markRead,
      db.insert(notification).values({
        id: crypto.randomUUID(),
        userId: row.requesterId,
        actorId: row.addresseeId,
        type: "follow_request_declined",
        entityId: row.id,
      }),
    ]);
  } else {
    await markRead;
  }
  return row;
}

// Delete any follow row, whatever its status or owner. Admin only. Mark
// the request notification read and create no result notification.
export async function deleteAnyFollow(
  db: Db,
  id: string,
): Promise<FollowRow | undefined> {
  const [row] = await db
    .delete(follow)
    .where(eq(follow.id, id))
    .returning();
  if (!row) {
    return undefined;
  }
  await markRequestNotificationRead(db, {
    userId: row.addresseeId,
    entityId: row.id,
    type: "follow_request",
    readAt: new Date(),
  });
  return row;
}
