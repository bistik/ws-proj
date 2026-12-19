/**
 * SELECT queries for the user list.
 */

import { asc, or, sql } from "drizzle-orm";
import { user } from "../schema";
import type { Db } from "../db";
import type { UserRow } from "./find-user";

type ListUsersOptions = {
  page: number;
  limit: number;
  search?: string;
};

// List one page of users, sorted by name, then id. Search matches the
// name or the email, case-insensitively.
export async function listUsers(
  db: Db,
  options: ListUsersOptions,
): Promise<{ rows: UserRow[]; total: number }> {
  const search = options.search?.trim();
  const filter =
    search === undefined || search === ""
      ? undefined
      : (() => {
          const pattern = `%${search.toLowerCase()}%`;
          return or(
            sql`lower(${user.name}) like ${pattern}`,
            sql`lower(${user.email}) like ${pattern}`,
          );
        })();

  const [rows, [countRow]] = await Promise.all([
    db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(user)
      .where(filter)
      .orderBy(asc(user.name), asc(user.id))
      .limit(options.limit)
      .offset((options.page - 1) * options.limit),
    db
      .select({ count: sql<number>`count(*)` })
      .from(user)
      .where(filter),
  ]);

  return { rows, total: Number(countRow?.count ?? 0) };
}
