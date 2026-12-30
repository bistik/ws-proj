/**
 * SELECT queries for the follow table.
 */

import {
  and,
  asc,
  desc,
  eq,
  isNotNull,
  isNull,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { follow, user } from "../schema";
import type { Db } from "../db";
import type { UserRow } from "../user/find-user";

// One row of the follow table.
export type FollowRow = typeof follow.$inferSelect;

// One follow row with both user summaries.
export type FollowWithUsersRow = FollowRow & {
  requester: UserRow;
  addressee: UserRow;
};

// Load the active row of one unordered user pair in either direction.
export async function findFollowByPair(
  db: Db,
  userId: string,
  otherId: string,
): Promise<FollowRow | undefined> {
  const [row] = await db
    .select()
    .from(follow)
    .where(
      or(
        and(
          eq(follow.requesterId, userId),
          eq(follow.addresseeId, otherId),
        ),
        and(
          eq(follow.requesterId, otherId),
          eq(follow.addresseeId, userId),
        ),
      ),
    )
    .limit(1);
  return row;
}

type FollowListView = "incoming" | "outgoing" | "accepted" | "all";

type ListFollowsOptions = {
  view: FollowListView;
  userId: string;
  page: number;
  limit: number;
  order: "asc" | "desc";
};

const requesterUser = alias(user, "requester_user");
const addresseeUser = alias(user, "addressee_user");

// List one page of follows for one view, with both user summaries.
export async function listFollows(
  db: Db,
  options: ListFollowsOptions,
): Promise<{ rows: FollowWithUsersRow[]; total: number }> {
  const filter =
    options.view === "incoming"
      ? and(
          isNull(follow.acceptedAt),
          eq(follow.addresseeId, options.userId),
        )
      : options.view === "outgoing"
        ? and(
            isNull(follow.acceptedAt),
            eq(follow.requesterId, options.userId),
          )
        : options.view === "accepted"
          ? and(
              isNotNull(follow.acceptedAt),
              or(
                eq(follow.requesterId, options.userId),
                eq(follow.addresseeId, options.userId),
              ),
            )
          : undefined;
  const orderBy =
    options.order === "asc"
      ? [asc(follow.createdAt), sql`follow.rowid asc`]
      : [desc(follow.createdAt), sql`follow.rowid desc`];
  const [rows, [countRow]] = await Promise.all([
    db
      .select({
        follow,
        requesterName: requesterUser.name,
        requesterEmail: requesterUser.email,
        addresseeName: addresseeUser.name,
        addresseeEmail: addresseeUser.email,
      })
      .from(follow)
      .innerJoin(requesterUser, eq(requesterUser.id, follow.requesterId))
      .innerJoin(addresseeUser, eq(addresseeUser.id, follow.addresseeId))
      .where(filter)
      .orderBy(...orderBy)
      .limit(options.limit)
      .offset((options.page - 1) * options.limit),
    db.select({ count: sql<number>`count(*)` }).from(follow).where(filter),
  ]);
  return {
    rows: rows.map((row) => ({
      ...row.follow,
      requester: {
        id: row.follow.requesterId,
        name: row.requesterName,
        email: row.requesterEmail,
      },
      addressee: {
        id: row.follow.addresseeId,
        name: row.addresseeName,
        email: row.addresseeEmail,
      },
    })),
    total: Number(countRow?.count ?? 0),
  };
}
