/**
 * INSERT, UPDATE, and DELETE queries for the follow table.
 */

import { and, eq, or } from "drizzle-orm";
import { follow, notification } from "../schema";
import type { Db } from "../db";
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
      status: "pending",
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
};

// Accept one pending request of one addressee.
export async function acceptFollowRequest(
  db: Db,
  input: AcceptFollowRequestInput,
): Promise<FollowRow | undefined> {
  const [row] = await db
    .update(follow)
    .set({ status: "accepted", acceptedAt: input.acceptedAt })
    .where(
      and(
        eq(follow.id, input.id),
        eq(follow.addresseeId, input.addresseeId),
        eq(follow.status, "pending"),
      ),
    )
    .returning();
  return row;
}

type DeclineFollowRequestInput = {
  id: string;
  addresseeId: string;
};

// Decline one pending request of one addressee.
export async function declineFollowRequest(
  db: Db,
  input: DeclineFollowRequestInput,
): Promise<FollowRow | undefined> {
  const [row] = await db
    .delete(follow)
    .where(
      and(
        eq(follow.id, input.id),
        eq(follow.addresseeId, input.addresseeId),
        eq(follow.status, "pending"),
      ),
    )
    .returning();
  return row;
}

type CancelFollowRequestInput = {
  id: string;
  requesterId: string;
};

// Cancel one pending request of one requester.
export async function cancelFollowRequest(
  db: Db,
  input: CancelFollowRequestInput,
): Promise<FollowRow | undefined> {
  const [row] = await db
    .delete(follow)
    .where(
      and(
        eq(follow.id, input.id),
        eq(follow.requesterId, input.requesterId),
        eq(follow.status, "pending"),
      ),
    )
    .returning();
  return row;
}

type DeleteAcceptedFollowInput = {
  id: string;
  userId: string;
};

// Unfollow one accepted row as one of its two users.
export async function deleteAcceptedFollowForParticipant(
  db: Db,
  input: DeleteAcceptedFollowInput,
): Promise<FollowRow | undefined> {
  const [row] = await db
    .delete(follow)
    .where(
      and(
        eq(follow.id, input.id),
        eq(follow.status, "accepted"),
        or(
          eq(follow.requesterId, input.userId),
          eq(follow.addresseeId, input.userId),
        ),
      ),
    )
    .returning();
  return row;
}

// Delete any follow row, whatever its status or owner. Admin only.
export async function deleteAnyFollow(
  db: Db,
  id: string,
): Promise<FollowRow | undefined> {
  const [row] = await db
    .delete(follow)
    .where(eq(follow.id, id))
    .returning();
  return row;
}
