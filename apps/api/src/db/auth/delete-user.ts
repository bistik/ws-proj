/**
 * DELETE queries for auth cleanup after a failed sign-up.
 */

import { eq } from "drizzle-orm";
import type { Db } from "../db";
import { account, session, user } from "../schema";

// Delete one user and its auth rows by email.
export async function deleteUserByEmail(db: Db, email: string) {
  const [row] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, email.toLowerCase()))
    .limit(1);
  if (!row) {
    return;
  }
  await db.batch([
    db.delete(session).where(eq(session.userId, row.id)),
    db.delete(account).where(eq(account.userId, row.id)),
    db.delete(user).where(eq(user.id, row.id)),
  ]);
}
