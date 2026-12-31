/**
 * SELECT queries for the user list.
 */

import { asc, sql } from "drizzle-orm";
import { user } from "../schema";
import type { Db } from "../db";
import type { UserRow } from "./find-user";

type UserListRow = UserRow & {
  role: string;
};

type ListUsersOptions = {
  page: number;
  limit: number;
  search?: string;
  searchField?: "name" | "email";
};

// List one page of users, sorted by name, then id. Search matches the
// chosen field case-insensitively, or the name and email when omitted.
export async function listUsers(
  db: Db,
  options: ListUsersOptions,
): Promise<{ rows: UserListRow[]; total: number }> {
  const search = options.search?.trim();
  const start = (options.page - 1) * options.limit;
  const baseQuery = () =>
    db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      })
      .from(user);

  if (search === undefined || search === "") {
    const [rows, [countRow]] = await Promise.all([
      baseQuery()
        .orderBy(asc(user.name), asc(user.id))
        .limit(options.limit)
        .offset(start),
      db.select({ count: sql<number>`count(*)` }).from(user),
    ]);
    return { rows, total: Number(countRow?.count ?? 0) };
  }

  // SQLite lower() folds ASCII letters only. Filter and sort in JS so
  // non-ASCII names and emails match case-insensitively.
  const needle = search.toLowerCase();
  const matched = (await baseQuery())
    .filter((row) => {
      if (options.searchField === "name") {
        return row.name.toLowerCase().includes(needle);
      }
      if (options.searchField === "email") {
        return row.email.toLowerCase().includes(needle);
      }
      return (
        row.name.toLowerCase().includes(needle) ||
        row.email.toLowerCase().includes(needle)
      );
    })
    .sort((left, right) => {
      if (left.name < right.name) return -1;
      if (left.name > right.name) return 1;
      if (left.id < right.id) return -1;
      if (left.id > right.id) return 1;
      return 0;
    });

  return {
    rows: matched.slice(start, start + options.limit),
    total: matched.length,
  };
}
