/**
 * SELECT queries for the worksheet table.
 *
 * Every query uses an explicit actor scope or reads by id for the
 * readable question endpoints. Soft-deleted rows are never returned.
 */

import { and, asc, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { user, worksheet, worksheetSubmission } from "../schema";
import type { Db } from "../db";
import type { OwnerScope } from "../scope";

// One row of the worksheet table.
export type WorksheetRow = typeof worksheet.$inferSelect;

// Load one active worksheet by id inside the actor scope. Return
// undefined when it does not exist, is soft-deleted, or is out of scope.
export async function findActiveWorksheet(
  db: Db,
  id: string,
  scope: OwnerScope,
): Promise<WorksheetRow | undefined> {
  const [row] = await db
    .select()
    .from(worksheet)
    .where(
      and(
        eq(worksheet.id, id),
        scope.allOwners ? undefined : eq(worksheet.userId, scope.userId),
        isNull(worksheet.deletedAt),
      ),
    )
    .limit(1);
  return row;
}

// Load one active worksheet by id, for any owner. Return undefined when
// it does not exist or is soft-deleted. Used by the question read
// endpoints: a worksheet is readable by every authenticated user.
export async function findActiveWorksheetById(
  db: Db,
  id: string,
): Promise<WorksheetRow | undefined> {
  const [row] = await db
    .select()
    .from(worksheet)
    .where(and(eq(worksheet.id, id), isNull(worksheet.deletedAt)))
    .limit(1);
  return row;
}

// Load the active worksheets of one unit ordered by position.
export async function listActiveUnitWorksheets(
  db: Db,
  unitId: string,
): Promise<WorksheetRow[]> {
  return db
    .select()
    .from(worksheet)
    .where(and(eq(worksheet.unitId, unitId), isNull(worksheet.deletedAt)))
    .orderBy(asc(worksheet.position), sql`worksheet.rowid asc`);
}

// Return the max active position of one unit. Return 0 without one.
export async function findMaxActiveWorksheetPosition(
  db: Db,
  unitId: string,
): Promise<number> {
  const [row] = await db
    .select({ max: sql<number | null>`max(${worksheet.position})` })
    .from(worksheet)
    .where(and(eq(worksheet.unitId, unitId), isNull(worksheet.deletedAt)));
  return row?.max ?? 0;
}

export type ListOptions = {
  page: number;
  limit: number;
  order: "asc" | "desc" | "latest_submission" | "position";
  // With true, keep only the worksheets with at least one submission.
  hasSubmissions?: boolean;
  // Keep only the worksheets that store this unit id.
  unitId?: string;
};

// One row of the list query. The submission fields come from the left
// join on worksheet_submission. The owner fields come from the join on
// user.
export type WorksheetListRow = WorksheetRow & {
  submissionCount: number;
  // Unix seconds of the newest submission. Null without one.
  latestSubmissionAt: number | null;
  ownerName: string;
  ownerEmail: string;
};

// List one page of active worksheets in the actor scope, with the
// submission count, the latest submission date, and the owner fields of
// each worksheet. Also count the worksheets that pass the same filter.
export async function listActiveWorksheets(
  db: Db,
  scope: OwnerScope,
  options: ListOptions,
): Promise<{ rows: WorksheetListRow[]; total: number }> {
  // The unitId filter checks the stored column only. It does not
  // validate the unit.
  const active = and(
    scope.allOwners ? undefined : eq(worksheet.userId, scope.userId),
    isNull(worksheet.deletedAt),
    options.unitId === undefined ? undefined : eq(worksheet.unitId, options.unitId),
  );

  // COUNT never returns null. With no submission row it stays 0, so a
  // left join keeps the worksheet in the list. MAX returns null then.
  const submissionCount = sql<number>`count(${worksheetSubmission.id})`;
  const latestSubmissionAt = sql<
    number | null
  >`max(${worksheetSubmission.createdAt})`;

  const submissions = eq(worksheetSubmission.worksheetId, worksheet.id);
  const having = options.hasSubmissions ? gt(submissionCount, 0) : undefined;

  // created_at has second precision. Add rowid as a tiebreaker so rows
  // created in the same second keep their insertion order. A DESC
  // sort on MAX puts the null groups of the left join last.
  const orderBy =
    options.order === "latest_submission"
      ? [desc(latestSubmissionAt), sql`worksheet.rowid desc`]
      : options.order === "position"
        ? [asc(worksheet.position), sql`worksheet.rowid asc`]
        : options.order === "asc"
          ? [asc(worksheet.createdAt), sql`worksheet.rowid asc`]
          : [desc(worksheet.createdAt), sql`worksheet.rowid desc`];

  // Without the filter, a plain count of the worksheet rows is cheaper
  // than counting the groups of the join. With it, count the groups
  // that pass the same having clause, so the pagination total stays
  // correct.
  const countQuery = options.hasSubmissions
    ? db
        .select({ count: sql<number>`count(*)` })
        .from(
          db
            .select({ one: sql<number>`1` })
            .from(worksheet)
            .leftJoin(worksheetSubmission, submissions)
            .where(active)
            .groupBy(worksheet.id)
            .having(having)
            .as("groups"),
        )
    : db.select({ count: sql<number>`count(*)` }).from(worksheet).where(active);

  const [groups, [countRow]] = await Promise.all([
    db
      .select({
        worksheet: worksheet,
        submissionCount: submissionCount,
        latestSubmissionAt: latestSubmissionAt,
        ownerName: user.name,
        ownerEmail: user.email,
      })
      .from(worksheet)
      .innerJoin(user, eq(user.id, worksheet.userId))
      .leftJoin(worksheetSubmission, submissions)
      .where(active)
      .groupBy(worksheet.id, user.id)
      .having(having)
      .orderBy(...orderBy)
      .limit(options.limit)
      .offset((options.page - 1) * options.limit),
    countQuery,
  ]);

  const rows: WorksheetListRow[] = groups.map((group) => ({
    ...group.worksheet,
    submissionCount: Number(group.submissionCount),
    latestSubmissionAt: group.latestSubmissionAt,
    ownerName: group.ownerName,
    ownerEmail: group.ownerEmail,
  }));

  return { rows, total: Number(countRow?.count ?? 0) };
}
