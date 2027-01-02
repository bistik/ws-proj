/**
 * SELECT queries for track_assignment. Soft-deleted rows and tracks are
 * not returned. Callers check track ownership where it applies.
 */

import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import {
  track,
  trackAssignment,
  unit,
  user,
  worksheet,
  worksheetSubmission,
} from "../schema";
import type { Db } from "../db";
import type { OwnerScope } from "../scope";

// One row of the track_assignment table.
export type TrackAssignmentRow = typeof trackAssignment.$inferSelect;

// One assignment row with the title of its active track.
export type TrackAssignmentWithTitle = TrackAssignmentRow & {
  trackTitle: string;
};

// One assignment row with the track title and the user fields.
export type TrackAssignmentWithUser = TrackAssignmentRow & {
  trackTitle: string;
  userName: string;
  userEmail: string;
};

// One pending outgoing share with the track title and the target name.
export type OutgoingTrackShare = TrackAssignmentRow & {
  trackTitle: string;
  userName: string;
};

// Load one active assignment inside the actor scope with its track title.
export async function findActiveAssignment(
  db: Db,
  id: string,
  scope: OwnerScope,
): Promise<TrackAssignmentWithTitle | undefined> {
  const [row] = await db
    .select({ assignment: trackAssignment, trackTitle: track.title })
    .from(trackAssignment)
    .innerJoin(
      track,
      and(eq(track.id, trackAssignment.trackId), isNull(track.deletedAt)),
    )
    .where(
      and(
        eq(trackAssignment.id, id),
        scope.allOwners
          ? undefined
          : eq(trackAssignment.userId, scope.userId),
        isNull(trackAssignment.deletedAt),
      ),
    )
    .limit(1);
  return row ? { ...row.assignment, trackTitle: row.trackTitle } : undefined;
}

// Load one non-deleted assignment of one owner for one track, whatever
// its is_active flag. Used to reject a duplicate assignment with 409.
export async function findAssignmentByTrack(
  db: Db,
  userId: string,
  trackId: string,
): Promise<TrackAssignmentRow | undefined> {
  const [row] = await db
    .select()
    .from(trackAssignment)
    .where(
      and(
        eq(trackAssignment.userId, userId),
        eq(trackAssignment.trackId, trackId),
        isNull(trackAssignment.deletedAt),
      ),
    )
    .limit(1);
  return row;
}

// One worksheet of a track outline.
export type TrackOutlineWorksheet = {
  id: string;
  title: string;
  isDone: boolean;
};

// One unit of a track outline with its active worksheets.
export type TrackOutlineUnit = {
  id: string;
  title: string;
  worksheets: TrackOutlineWorksheet[];
};

// The latest track assignment of one user as an outline.
export type TrackOutline = {
  trackId: string;
  trackTitle: string;
  units: TrackOutlineUnit[];
};

// Load the current accepted non-deleted assignment of one user, or the
// newest accepted non-deleted assignment when no row is current. Include
// ordered units and worksheets ordered by position.
export async function findLatestTrackOutline(
  db: Db,
  userId: string,
): Promise<TrackOutline | undefined> {
  const [row] = await db
    .select({ trackId: track.id, trackTitle: track.title })
    .from(trackAssignment)
    .innerJoin(
      track,
      and(eq(track.id, trackAssignment.trackId), isNull(track.deletedAt)),
    )
    .where(
      and(
        eq(trackAssignment.userId, userId),
        isNull(trackAssignment.deletedAt),
        isNotNull(trackAssignment.acceptedAt),
      ),
    )
    .orderBy(
      desc(trackAssignment.isActive),
      desc(trackAssignment.createdAt),
      sql`track_assignment.rowid desc`,
    )
    .limit(1);
  if (!row) {
    return undefined;
  }

  const unitRows = await db
    .select({ id: unit.id, title: unit.title })
    .from(unit)
    .where(and(eq(unit.trackId, row.trackId), isNull(unit.deletedAt)))
    .orderBy(asc(unit.trackPosition), sql`unit.rowid asc`);

  // Order worksheets inside each unit by position ascending.
  const worksheetRows = await db
    .select({
      unitId: unit.id,
      id: worksheet.id,
      title: worksheet.title,
      status: worksheetSubmission.status,
    })
    .from(worksheet)
    .innerJoin(
      unit,
      and(eq(unit.id, worksheet.unitId), isNull(unit.deletedAt)),
    )
    .leftJoin(
      worksheetSubmission,
      and(
        eq(worksheetSubmission.worksheetId, worksheet.id),
        eq(worksheetSubmission.userId, userId),
      ),
    )
    .where(
      and(eq(unit.trackId, row.trackId), isNull(worksheet.deletedAt)),
    )
    .orderBy(asc(worksheet.position), sql`worksheet.rowid asc`);

  const worksheetsByUnit = new Map<string, TrackOutlineWorksheet[]>();
  for (const sheet of worksheetRows) {
    const list = worksheetsByUnit.get(sheet.unitId) ?? [];
    list.push({
      id: sheet.id,
      title: sheet.title,
      isDone: sheet.status === "submitted" || sheet.status === "graded",
    });
    worksheetsByUnit.set(sheet.unitId, list);
  }

  return {
    trackId: row.trackId,
    trackTitle: row.trackTitle,
    units: unitRows.map((item) => ({
      id: item.id,
      title: item.title,
      worksheets: worksheetsByUnit.get(item.id) ?? [],
    })),
  };
}

// List the accepted non-deleted assignments of one user with track titles.
export async function listAcceptedAssignmentsByUser(
  db: Db,
  userId: string,
): Promise<TrackAssignmentWithTitle[]> {
  const groups = await db
    .select({ assignment: trackAssignment, trackTitle: track.title })
    .from(trackAssignment)
    .innerJoin(
      track,
      and(eq(track.id, trackAssignment.trackId), isNull(track.deletedAt)),
    )
    .where(
      and(
        eq(trackAssignment.userId, userId),
        isNotNull(trackAssignment.acceptedAt),
        isNull(trackAssignment.deletedAt),
      ),
    )
    .orderBy(
      desc(trackAssignment.isActive),
      desc(trackAssignment.createdAt),
      sql`track_assignment.rowid desc`,
    );
  return groups.map((group) => ({
    ...group.assignment,
    trackTitle: group.trackTitle,
  }));
}

type AssignmentListOptions = {
  page: number;
  limit: number;
  order: "asc" | "desc";
  isActive?: boolean;
};

// List one page of non-deleted assignments in the actor scope, with the
// title of the active track. Also count the rows that pass the same
// filter.
export async function listActiveAssignments(
  db: Db,
  scope: OwnerScope,
  options: AssignmentListOptions,
): Promise<{ rows: TrackAssignmentWithTitle[]; total: number }> {
  const filter = and(
    scope.allOwners
      ? undefined
      : eq(trackAssignment.userId, scope.userId),
    isNull(trackAssignment.deletedAt),
    isNull(track.deletedAt),
    options.isActive === undefined
      ? undefined
      : eq(trackAssignment.isActive, options.isActive),
  );

  // created_at has second precision. Add rowid as a tiebreaker so rows
  // created in the same second keep their insertion order.
  const orderBy =
    options.order === "asc"
      ? [asc(trackAssignment.createdAt), sql`track_assignment.rowid asc`]
      : [desc(trackAssignment.createdAt), sql`track_assignment.rowid desc`];

  const [groups, [countRow]] = await Promise.all([
    db
      .select({ assignment: trackAssignment, trackTitle: track.title })
      .from(trackAssignment)
      .innerJoin(track, eq(track.id, trackAssignment.trackId))
      .where(filter)
      .orderBy(...orderBy)
      .limit(options.limit)
      .offset((options.page - 1) * options.limit),
    db
      .select({ count: sql<number>`count(*)` })
      .from(trackAssignment)
      .innerJoin(track, eq(track.id, trackAssignment.trackId))
      .where(filter),
  ]);

  const rows = groups.map((group) => ({
    ...group.assignment,
    trackTitle: group.trackTitle,
  }));
  return { rows, total: Number(countRow?.count ?? 0) };
}

type TrackAssignmentListOptions = {
  page: number;
  limit: number;
  order: "asc" | "desc";
};

// List one page of non-deleted assignments of one track for all users,
// with the track title and the user fields. Also count the rows that
// pass the same filter.
export async function listTrackAssignments(
  db: Db,
  trackId: string,
  options: TrackAssignmentListOptions,
): Promise<{ rows: TrackAssignmentWithUser[]; total: number }> {
  const filter = and(
    eq(trackAssignment.trackId, trackId),
    isNull(trackAssignment.deletedAt),
    isNull(track.deletedAt),
  );

  // created_at has second precision. Add rowid as a tiebreaker so rows
  // created in the same second keep their insertion order.
  const orderBy =
    options.order === "asc"
      ? [asc(trackAssignment.createdAt), sql`track_assignment.rowid asc`]
      : [desc(trackAssignment.createdAt), sql`track_assignment.rowid desc`];

  const [groups, [countRow]] = await Promise.all([
    db
      .select({
        assignment: trackAssignment,
        trackTitle: track.title,
        userName: user.name,
        userEmail: user.email,
      })
      .from(trackAssignment)
      .innerJoin(track, eq(track.id, trackAssignment.trackId))
      .innerJoin(user, eq(user.id, trackAssignment.userId))
      .where(filter)
      .orderBy(...orderBy)
      .limit(options.limit)
      .offset((options.page - 1) * options.limit),
    db
      .select({ count: sql<number>`count(*)` })
      .from(trackAssignment)
      .innerJoin(track, eq(track.id, trackAssignment.trackId))
      .innerJoin(user, eq(user.id, trackAssignment.userId))
      .where(filter),
  ]);

  const rows = groups.map((group) => ({
    ...group.assignment,
    trackTitle: group.trackTitle,
    userName: group.userName,
    userEmail: group.userEmail,
  }));
  return { rows, total: Number(countRow?.count ?? 0) };
}

// List one page of pending outgoing shares on active owned tracks, with
// the track title and the target user name. Also count the same rows.
export async function listOutgoingPendingAssignments(
  db: Db,
  ownerId: string,
  options: TrackAssignmentListOptions,
): Promise<{ rows: OutgoingTrackShare[]; total: number }> {
  const filter = and(
    eq(track.userId, ownerId),
    isNull(track.deletedAt),
    isNull(trackAssignment.deletedAt),
    isNull(trackAssignment.acceptedAt),
  );

  // created_at has second precision. Add rowid as a tiebreaker so rows
  // created in the same second keep their insertion order.
  const orderBy =
    options.order === "asc"
      ? [asc(trackAssignment.createdAt), sql`track_assignment.rowid asc`]
      : [desc(trackAssignment.createdAt), sql`track_assignment.rowid desc`];

  const [groups, [countRow]] = await Promise.all([
    db
      .select({
        assignment: trackAssignment,
        trackTitle: track.title,
        userName: user.name,
      })
      .from(trackAssignment)
      .innerJoin(track, eq(track.id, trackAssignment.trackId))
      .innerJoin(user, eq(user.id, trackAssignment.userId))
      .where(filter)
      .orderBy(...orderBy)
      .limit(options.limit)
      .offset((options.page - 1) * options.limit),
    db
      .select({ count: sql<number>`count(*)` })
      .from(trackAssignment)
      .innerJoin(track, eq(track.id, trackAssignment.trackId))
      .innerJoin(user, eq(user.id, trackAssignment.userId))
      .where(filter),
  ]);

  const rows = groups.map((group) => ({
    ...group.assignment,
    trackTitle: group.trackTitle,
    userName: group.userName,
  }));
  return { rows, total: Number(countRow?.count ?? 0) };
}
