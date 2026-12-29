/**
 * SELECT queries for the LLM call audit list.
 */

import { asc, desc, sql } from "drizzle-orm";
import { llmCall } from "../schema";
import type { Db } from "../db";

// One row of the llm_call table.
export type LlmCallRow = typeof llmCall.$inferSelect;

type ListLlmCallsOptions = {
  page: number;
  limit: number;
  order: "asc" | "desc";
};

// List one page of all LLM call rows across all users.
export async function listLlmCalls(
  db: Db,
  options: ListLlmCallsOptions,
): Promise<{ rows: LlmCallRow[]; total: number }> {
  // created_at has second precision. Add rowid as a tiebreaker so rows
  // created in the same second keep a stable order across pages.
  const orderBy =
    options.order === "asc"
      ? [asc(llmCall.createdAt), sql`llm_call.rowid asc`]
      : [desc(llmCall.createdAt), sql`llm_call.rowid desc`];

  const [rows, [countRow]] = await Promise.all([
    db
      .select()
      .from(llmCall)
      .orderBy(...orderBy)
      .limit(options.limit)
      .offset((options.page - 1) * options.limit),
    db.select({ count: sql<number>`count(*)` }).from(llmCall),
  ]);

  return { rows, total: Number(countRow?.count ?? 0) };
}
