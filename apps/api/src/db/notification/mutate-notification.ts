/**
 * UPDATE queries for the notification table.
 */

import { and, eq, isNull } from "drizzle-orm";
import { notification, user } from "../schema";
import type { Db } from "../db";
import type { NotificationWithActor } from "./get-notification";

type MarkNotificationReadInput = {
  id: string;
  userId: string;
  readAt: Date;
};

// Mark one notification of one recipient as read. Keep the first readAt
// value on a repeated call.
export async function markNotificationRead(
  db: Db,
  input: MarkNotificationReadInput,
): Promise<NotificationWithActor | undefined> {
  const where = and(
    eq(notification.id, input.id),
    eq(notification.userId, input.userId),
  );
  const [existing] = await db
    .select({ row: notification, actorName: user.name })
    .from(notification)
    .innerJoin(user, eq(user.id, notification.actorId))
    .where(where)
    .limit(1);
  if (!existing) {
    return undefined;
  }
  const actor = { id: existing.row.actorId, name: existing.actorName };
  if (existing.row.readAt) {
    return { ...existing.row, actor };
  }
  const [row] = await db
    .update(notification)
    .set({ readAt: input.readAt })
    .where(and(where, isNull(notification.readAt)))
    .returning();
  if (row) {
    return { ...row, actor };
  }
  const [reread] = await db
    .select({ row: notification, actorName: user.name })
    .from(notification)
    .innerJoin(user, eq(user.id, notification.actorId))
    .where(where)
    .limit(1);
  return reread
    ? {
        ...reread.row,
        actor: { id: reread.row.actorId, name: reread.actorName },
      }
    : undefined;
}

type MarkRequestNotificationReadInput = {
  userId: string;
  entityId: string;
  type: "follow_request" | "track_share_request";
  readAt: Date;
};

// Build the update query that marks the original request notification
// of one recipient as read.
export function markRequestNotificationRead(
  db: Db,
  input: MarkRequestNotificationReadInput,
) {
  return db
    .update(notification)
    .set({ readAt: input.readAt })
    .where(
      and(
        eq(notification.userId, input.userId),
        eq(notification.entityId, input.entityId),
        eq(notification.type, input.type),
        isNull(notification.readAt),
      ),
    );
}
