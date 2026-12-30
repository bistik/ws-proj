/**
 * SELECT queries for the follow table.
 */

import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { follow, user } from "../schema";
import type { Db } from "../db";
import type { UserRow } from "../user/find-user";

// One row of the follow table.
export type FollowRow = typeof follow.$inferSelect;

// Load one follow row by id, whatever its status.
export async function findFollowById(
  db: Db,
  id: string,
): Promise<FollowRow | undefined> {
  const [row] = await db
    .select()
    .from(follow)
    .where(eq(follow.id, id))
    .limit(1);
  return row;
}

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

// List the pending incoming requests of one addressee.
export async function listIncomingRequests(
  db: Db,
  userId: string,
): Promise<FollowRow[]> {
  return db
    .select()
    .from(follow)
    .where(
      and(eq(follow.addresseeId, userId), eq(follow.status, "pending")),
    )
    .orderBy(desc(follow.createdAt), sql`follow.rowid desc`);
}

// List the pending outgoing requests of one requester.
export async function listOutgoingRequests(
  db: Db,
  userId: string,
): Promise<FollowRow[]> {
  return db
    .select()
    .from(follow)
    .where(
      and(eq(follow.requesterId, userId), eq(follow.status, "pending")),
    )
    .orderBy(desc(follow.createdAt), sql`follow.rowid desc`);
}

// List the accepted mutual peers of one user. The list is the same for
// followers and following because an accepted follow is mutual.
export async function listAcceptedPeers(
  db: Db,
  userId: string,
): Promise<UserRow[]> {
  const rows = await db
    .select({
      requesterId: follow.requesterId,
      addresseeId: follow.addresseeId,
    })
    .from(follow)
    .where(
      and(
        eq(follow.status, "accepted"),
        or(eq(follow.requesterId, userId), eq(follow.addresseeId, userId)),
      ),
    )
    .orderBy(desc(follow.createdAt), sql`follow.rowid desc`);
  if (rows.length === 0) {
    return [];
  }
  const peerIds = rows.map((row) =>
    row.requesterId === userId ? row.addresseeId : row.requesterId,
  );
  const users = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(inArray(user.id, peerIds));
  const byId = new Map(users.map((row) => [row.id, row]));
  return peerIds.flatMap((id) => {
    const peer = byId.get(id);
    return peer ? [peer] : [];
  });
}

type ListAllFollowsOptions = {
  page: number;
  limit: number;
  order: "asc" | "desc";
};

// List one page of all follows for the admin list.
export async function listAllFollows(
  db: Db,
  options: ListAllFollowsOptions,
): Promise<{ rows: FollowRow[]; total: number }> {
  const orderBy =
    options.order === "asc"
      ? [asc(follow.createdAt), sql`follow.rowid asc`]
      : [desc(follow.createdAt), sql`follow.rowid desc`];
  const [rows, [countRow]] = await Promise.all([
    db
      .select()
      .from(follow)
      .orderBy(...orderBy)
      .limit(options.limit)
      .offset((options.page - 1) * options.limit),
    db.select({ count: sql<number>`count(*)` }).from(follow),
  ]);
  return { rows, total: Number(countRow?.count ?? 0) };
}
