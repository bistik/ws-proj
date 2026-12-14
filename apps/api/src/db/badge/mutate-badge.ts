/**
 * INSERT and UPDATE queries for the badge table.
 *
 * The UPDATE queries filter by owner and by deleted_at inside the SQL
 * statement. So no other request can change a row between the check
 * and the update. They return undefined when the row is missing,
 * soft-deleted, or owned by another user.
 */

import { and, eq, isNull } from "drizzle-orm";
import { badge } from "../schema";
import type { Db } from "../db";
import type { BadgeRow } from "./get-badge";

export type InsertBadgeInput = {
  id: string;
  title: string;
  url: string;
  userId: string;
};

// Insert one badge. Return the stored row.
export async function insertBadge(
  db: Db,
  input: InsertBadgeInput,
): Promise<BadgeRow> {
  const [row] = await db.insert(badge).values(input).returning();
  return row;
}

export type UpdateBadgeInput = {
  id: string;
  userId: string;
  title?: string;
  url?: string;
};

// Update the title and the url of one active badge of one owner. Each
// field is optional. An absent field stays unchanged.
export async function updateBadge(
  db: Db,
  input: UpdateBadgeInput,
): Promise<BadgeRow | undefined> {
  const changes: { title?: string; url?: string; updatedAt: Date } = {
    updatedAt: new Date(),
  };
  if (input.title !== undefined) {
    changes.title = input.title;
  }
  if (input.url !== undefined) {
    changes.url = input.url;
  }

  const [row] = await db
    .update(badge)
    .set(changes)
    .where(
      and(
        eq(badge.id, input.id),
        eq(badge.userId, input.userId),
        isNull(badge.deletedAt),
      ),
    )
    .returning();
  return row;
}

export type SoftDeleteBadgeInput = {
  id: string;
  userId: string;
};

// Soft delete one active badge of one owner. The row stays in the
// database, so a future restore stays possible.
export async function softDeleteBadge(
  db: Db,
  input: SoftDeleteBadgeInput,
): Promise<BadgeRow | undefined> {
  const [row] = await db
    .update(badge)
    .set({ deletedAt: new Date() })
    .where(
      and(
        eq(badge.id, input.id),
        eq(badge.userId, input.userId),
        isNull(badge.deletedAt),
      ),
    )
    .returning();
  return row;
}
