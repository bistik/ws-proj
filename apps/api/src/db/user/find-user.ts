/**
 * SELECT queries for the user table.
 */

import { eq } from "drizzle-orm";
import { user } from "../schema";
import type { Db } from "../db";

// One user row in the API response shape.
export type UserRow = {
  id: string;
  name: string;
  email: string;
};

// One user row with the role for the admin detail response.
export type UserDetailRow = UserRow & {
  role: string;
};

// Load one user by id. Return undefined when the user does not exist.
export async function findUser(
  db: Db,
  id: string,
): Promise<UserRow | undefined> {
  const [row] = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(eq(user.id, id))
    .limit(1);
  return row;
}

// Load one user with the role. Return undefined when the user is missing.
export async function findUserDetail(
  db: Db,
  id: string,
): Promise<UserDetailRow | undefined> {
  const [row] = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    })
    .from(user)
    .where(eq(user.id, id))
    .limit(1);
  return row;
}
