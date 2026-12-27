// INSERT helper for the LLM call audit table.

import type { Db } from "../db";
import { llmCall } from "../schema";

export type InsertLlmCallInput = {
  id: string;
  userId: string;
  kind: string;
  worksheetId: string;
  sourceQuestionId: string;
  resultQuestionId: string | null;
  model: string;
  status: string;
  inputTokens: number | null;
  outputTokens: number | null;
  durationMs: number | null;
};

// Insert one audit row. The created_at column uses the database default.
export async function insertLlmCall(
  db: Db,
  input: InsertLlmCallInput,
): Promise<void> {
  await db.insert(llmCall).values(input);
}
