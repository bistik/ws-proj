/**
 * SELECT queries for the notification table.
 */

import { desc, eq, sql } from "drizzle-orm";
import { notification } from "../schema";
import type { Db } from "../db";

// One row of the notification table.
export type NotificationRow = typeof notification.$inferSelect;

// List the notifications of one recipient, newest first.
export async function listNotifications(
  db: Db,
  userId: string,
): Promise<NotificationRow[]> {
  return db
    .select()
    .from(notification)
    .where(eq(notification.userId, userId))
    .orderBy(desc(notification.createdAt), sql`notification.rowid desc`);
}
