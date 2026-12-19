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
