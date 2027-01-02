/**
 * SELECT queries for the notification table.
 */

import { desc, eq, sql } from "drizzle-orm";
import { notification, user } from "../schema";
import type { Db } from "../db";

// One row of the notification table.
export type NotificationRow = typeof notification.$inferSelect;

// One notification row with the actor summary.
export type NotificationWithActor = NotificationRow & {
  actor: { id: string; name: string };
};

// List the notifications of one recipient, newest first.
export async function listNotifications(
  db: Db,
  userId: string,
): Promise<NotificationWithActor[]> {
  const rows = await db
    .select({ row: notification, actorName: user.name })
    .from(notification)
    .innerJoin(user, eq(user.id, notification.actorId))
    .where(eq(notification.userId, userId))
    .orderBy(desc(notification.createdAt), sql`notification.rowid desc`);
  return rows.map(({ row, actorName }) => ({
    ...row,
    actor: { id: row.actorId, name: actorName },
  }));
}
