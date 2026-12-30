/**
 * UPDATE queries for the notification table.
 */

import { and, eq, isNull } from "drizzle-orm";
import { notification } from "../schema";
import type { Db } from "../db";
import type { NotificationRow } from "./get-notification";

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
): Promise<NotificationRow | undefined> {
  const where = and(
    eq(notification.id, input.id),
    eq(notification.userId, input.userId),
  );
  const [existing] = await db
    .select()
    .from(notification)
    .where(where)
    .limit(1);
  if (!existing) {
    return undefined;
  }
  if (existing.readAt) {
    return existing;
  }
  const [row] = await db
    .update(notification)
    .set({ readAt: input.readAt })
    .where(and(where, isNull(notification.readAt)))
    .returning();
  if (row) {
    return row;
  }
  const [reread] = await db
    .select()
    .from(notification)
    .where(where)
    .limit(1);
  return reread;
}
