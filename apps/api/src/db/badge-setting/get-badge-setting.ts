// SELECT queries for the badge_setting table. Issue #213 reads only the
// global row. NULL `worksheet_id` is the global setting. A value is a
// worksheet override.

import { and, eq, isNull, or } from "drizzle-orm";
import { badgeSetting } from "../schema";
import type { Db } from "../db";

// One row of the badge_setting table.
export type BadgeSettingRow = typeof badgeSetting.$inferSelect;

// Load the global shared badge setting. Return undefined when no row
// exists.
export async function findGlobalBadgeSetting(
  db: Db,
): Promise<BadgeSettingRow | undefined> {
  const [row] = await db
    .select()
    .from(badgeSetting)
    .where(
      and(eq(badgeSetting.id, "default"), isNull(badgeSetting.worksheetId)),
    )
    .limit(1);
  return row;
}

// Tell whether any badge_setting row uses one badge in any role. It
// checks the global row and every worksheet override.
export async function isBadgeUsedInBadgeSetting(
  db: Db,
  badgeId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: badgeSetting.id })
    .from(badgeSetting)
    .where(
      or(
        eq(badgeSetting.completionBadgeId, badgeId),
        eq(badgeSetting.silverBadgeId, badgeId),
        eq(badgeSetting.goldBadgeId, badgeId),
      ),
    )
    .limit(1);
  return row !== undefined;
}
