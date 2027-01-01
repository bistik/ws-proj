/**
 * SELECT queries for email and password sign-in checks.
 */

import { and, eq } from "drizzle-orm";
import type { Db } from "../db";
import { account, user } from "../schema";

export type CredentialUser = {
  emailVerified: boolean;
  password: string | null;
  role: string;
};

// Load the email verification flag, role, and password hash for one credential user.
export async function findCredentialUserByEmail(
  db: Db,
  email: string,
): Promise<CredentialUser | undefined> {
  const [row] = await db
    .select({
      emailVerified: user.emailVerified,
      password: account.password,
      role: user.role,
    })
    .from(user)
    .innerJoin(account, eq(account.userId, user.id))
    .where(
      and(
        eq(user.email, email.toLowerCase()),
        eq(account.providerId, "credential"),
      ),
    )
    .limit(1);
  return row;
}
