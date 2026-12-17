import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";

/**
 * Schema tests for the singular table rename of issue #151.
 * The database must use singular names for the question and
 * submission tables. The d1_migrations table can stay plural.
 */

// Read the table names from the sqlite_master schema table.
async function tableExists(name: string) {
  const row = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
  )
    .bind(name)
    .first<{ name: string }>();
  return row !== null;
}

describe("singular table names", () => {
  test("creates the six renamed tables with singular names", async () => {
    const names = [
      "question_option",
      "question_answer_slot",
      "worksheet_submission",
      "question_submission",
      "question_submission_option",
      "question_submission_answer",
    ];

    for (const name of names) {
      expect(await tableExists(name), `${name} must exist`).toBe(true);
    }
  });

  test("removes the six old plural table names", async () => {
    const names = [
      "question_options",
      "question_answer_slots",
      "worksheet_submissions",
      "question_submissions",
      "question_submission_options",
      "question_submission_answers",
    ];

    for (const name of names) {
      expect(await tableExists(name), `${name} must not exist`).toBe(false);
    }
  });
});
