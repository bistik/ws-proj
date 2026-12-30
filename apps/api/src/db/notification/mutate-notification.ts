/**
 * UPDATE queries for the notification table.
 */

import { and, eq } from "drizzle-orm";
import { notification } from "../schema";
import type { Db } from "../db";
import type { NotificationRow } from "./get-notification";

type MarkNotificationReadInput = {
  id: string;
  userId: string;
  readAt: Date;
};

// Mark one notification of one recipient as read.
export async function markNotificationRead(
  db: Db,
  input: MarkNotificationReadInput,
): Promise<NotificationRow | undefined> {
  const [row] = await db
    .update(notification)
    .set({ readAt: input.readAt })
    .where(
      and(
        eq(notification.id, input.id),
        eq(notification.userId, input.userId),
      ),
    )
    .returning();
  return row;
}
