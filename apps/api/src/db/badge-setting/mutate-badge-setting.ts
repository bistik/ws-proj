// INSERT and UPDATE queries for the badge_setting table. Issue #213
// writes only the global row. The first save inserts it. A later save
// updates it and keeps created_by and created_at.

import { badgeSetting } from "../schema";
import type { Db } from "../db";
import type { BadgeSettingRow } from "./get-badge-setting";

export type SaveGlobalBadgeSettingInput = {
  completionBadgeId: string;
  silverBadgeId: string;
  goldBadgeId: string;
  userId: string;
};

// Insert or replace the global badge setting. Keep the original
// created_by and created_at on an update.
export async function saveGlobalBadgeSetting(
  db: Db,
  input: SaveGlobalBadgeSettingInput,
): Promise<BadgeSettingRow> {
  const now = new Date();
  const [row] = await db
    .insert(badgeSetting)
    .values({
      id: "default",
      worksheetId: null,
      completionBadgeId: input.completionBadgeId,
      silverBadgeId: input.silverBadgeId,
      goldBadgeId: input.goldBadgeId,
      createdBy: input.userId,
      updatedBy: input.userId,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: badgeSetting.id,
      set: {
        completionBadgeId: input.completionBadgeId,
        silverBadgeId: input.silverBadgeId,
        goldBadgeId: input.goldBadgeId,
        updatedBy: input.userId,
        updatedAt: now,
      },
    })
    .returning();
  return row;
}
