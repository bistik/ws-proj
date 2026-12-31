/**
 * SELECT queries for the follow table.
 */

import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { follow, track, trackAssignment, user } from "../schema";
import type { Db } from "../db";
import type { UserRow } from "../user/find-user";

// Accepted follow peer returned by the admin user detail follows list.
export type FollowPeerRow = {
  id: string;
  name: string;
  email: string;
};

// One row of the follow table.
export type FollowRow = typeof follow.$inferSelect;

// One user summary in a follow with the role.
type FollowUserRow = UserRow & { role: string };

// One follow row with both user summaries and the peer's current track.
export type FollowWithUsersRow = FollowRow & {
  requester: FollowUserRow;
  addressee: FollowUserRow;
  activeTrackId: string | null;
  activeTrackTitle: string | null;
};

// List the accepted follow peers of one user in both directions.
export async function listAcceptedFollowPeers(
  db: Db,
  userId: string,
): Promise<FollowPeerRow[]> {
  const outgoing = await db
    .select({
      id: addresseeUser.id,
      name: addresseeUser.name,
      email: addresseeUser.email,
    })
    .from(follow)
    .innerJoin(addresseeUser, eq(addresseeUser.id, follow.addresseeId))
    .where(
      and(
        eq(follow.requesterId, userId),
        isNotNull(follow.acceptedAt),
      ),
    );
  const incoming = await db
    .select({
      id: requesterUser.id,
      name: requesterUser.name,
      email: requesterUser.email,
    })
    .from(follow)
    .innerJoin(requesterUser, eq(requesterUser.id, follow.requesterId))
    .where(
      and(
        eq(follow.addresseeId, userId),
        isNotNull(follow.acceptedAt),
      ),
    );
  return [...outgoing, ...incoming];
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
        requesterRole: requesterUser.role,
        addresseeName: addresseeUser.name,
        addresseeEmail: addresseeUser.email,
        addresseeRole: addresseeUser.role,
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
  const activeTracks = new Map<string, { id: string; title: string }>();
  if (options.view === "accepted" && rows.length > 0) {
    const peerIds = rows.map((row) =>
      row.follow.requesterId === options.userId
        ? row.follow.addresseeId
        : row.follow.requesterId,
    );
    const trackRows = await db
      .select({
        userId: trackAssignment.userId,
        id: track.id,
        title: track.title,
      })
      .from(trackAssignment)
      .innerJoin(
        track,
        and(eq(track.id, trackAssignment.trackId), isNull(track.deletedAt)),
      )
      .where(
        and(
          inArray(trackAssignment.userId, peerIds),
          eq(trackAssignment.isActive, true),
          isNotNull(trackAssignment.acceptedAt),
          isNull(trackAssignment.deletedAt),
        ),
      );
    for (const item of trackRows) {
      activeTracks.set(item.userId, { id: item.id, title: item.title });
    }
  }
  return {
    rows: rows.map((row) => {
      const peerId =
        row.follow.requesterId === options.userId
          ? row.follow.addresseeId
          : row.follow.requesterId;
      const activeTrack = activeTracks.get(peerId);
      return {
        ...row.follow,
        requester: {
          id: row.follow.requesterId,
          name: row.requesterName,
          email: row.requesterEmail,
          role: row.requesterRole,
        },
        addressee: {
          id: row.follow.addresseeId,
          name: row.addresseeName,
          email: row.addresseeEmail,
          role: row.addresseeRole,
        },
        activeTrackId: activeTrack?.id ?? null,
        activeTrackTitle: activeTrack?.title ?? null,
      };
    }),
    total: Number(countRow?.count ?? 0),
  };
}
