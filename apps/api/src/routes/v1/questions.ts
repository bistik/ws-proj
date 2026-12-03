/**
 * Version 1 of the questions REST endpoints.
 *
 * This app is mounted at /api/v1 by src/routes/v1/index.ts. The
 * endpoints are sub-resources of the worksheets:
 *   POST   /worksheets/{worksheetId}/questions
 *   GET    /worksheets/{worksheetId}/questions
 *   GET    /worksheets/{worksheetId}/questions/{id}
 *   PATCH  /worksheets/{worksheetId}/questions/{id}
 *   DELETE /worksheets/{worksheetId}/questions/{id}
 *
 * Every route requires a Better Auth session. Send the session cookie or
 * an Authorization bearer token.
 *
 * The list and view endpoints have two views. The worksheet owner gets
 * the owner view with the answers: the is_correct flags of the options
 * and the expected answers of the answer slots. Every other
 * authenticated user gets the student view without the answers. The
 * mutation endpoints are restricted to the worksheet owner. A question
 * of another user's worksheet answers with 404. A delete is a soft
 * delete.
 *
 * These routes are plain Hono routes, not zod-openapi routes. They parse
 * the request body in the handler. This keeps them out of the generated
 * OpenAPI document at /api/openapi.json.
 */

import { Hono, type Context } from "hono";
import type { ZodType } from "zod";
import { buildAuth } from "../../auth";
import type { Bindings } from "../../bindings";
import { createDb, type Db } from "../../db/db";
import {
  findActiveWorksheet,
  findActiveWorksheetById,
} from "../../db/worksheet/get-worksheet";
import {
  countActiveQuestions,
  findActiveQuestion,
  listActiveQuestions,
  listQuestionAnswerSlots,
  listQuestionOptions,
  type QuestionAnswerSlotRow,
  type QuestionOptionRow,
  type QuestionRow,
} from "../../db/question/get-question";
import { httpError } from "../../http-error";
import {
  insertQuestion,
  softDeleteQuestion,
  updateQuestion,
} from "../../db/question/mutate-question";
import {
  CreateQuestionInputSchema,
  UpdateQuestionInputSchema,
} from "../../schemas/v1/question";

type Env = {
  Bindings: Bindings;
  Variables: {
    // Id of the authenticated user. Set by the middleware below.
    userId: string;
    // Drizzle instance of this request. Set by the middleware below.
    db: Db;
  };
};

// The maximum number of active questions per worksheet. The number may
// change later.
const MAX_QUESTIONS_PER_WORKSHEET = 50;

const questions = new Hono<Env>();

// Reject a request without a session. Otherwise store the user id and
// create the Drizzle instance of this request. Every handler reads it
// with c.get("db"), so no handler builds its own instance.
questions.use("*", async (c, next) => {
  const auth = buildAuth(c.env, c.req.url);
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session) {
    throw httpError(401, "Unauthorized");
  }
  c.set("userId", session.user.id);
  c.set("db", createDb(c.env.DB));
  await next();
});

// Throw 400. Used when the request body fails schema validation.
const badRequest = () => httpError(400, "Invalid request body");

// Throw 404. Used when a worksheet is missing, soft-deleted, or foreign.
const worksheetNotFound = () => httpError(404, "Worksheet not found");

// Throw 404. Used when a question is missing, soft-deleted, or outside
// the given worksheet.
const questionNotFound = () => httpError(404, "Question not found");

// Which fields a response contains. The owner view contains the
// answers. The student view hides them.
type View = "owner" | "student";

// Convert one question with its options and answer slots to JSON. Do not
// expose deleted_at. It is an internal column for the soft delete.
function toQuestionJson(
  row: QuestionRow,
  options: QuestionOptionRow[],
  answerSlots: QuestionAnswerSlotRow[],
  view: View,
) {
  return {
    id: row.id,
    worksheetId: row.worksheetId,
    position: row.position,
    questionType: row.questionType,
    promptText: row.promptText,
    promptImageUrl: row.promptImageUrl,
    points: row.points,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    options: options.map((option) => ({
      id: option.id,
      label: option.label,
      position: option.position,
      ...(view === "owner" ? { isCorrect: option.isCorrect } : {}),
    })),
    answerSlots: answerSlots.map((slot) => ({
      id: slot.id,
      slotIndex: slot.slotIndex,
      slotLabel: slot.slotLabel,
      ...(view === "owner" ? { expectedAnswer: slot.expectedAnswer } : {}),
    })),
  };
}

// Load the options and answer slots of one question and build the JSON
// response for the given view.
async function loadQuestionJson(db: Db, row: QuestionRow, view: View) {
  const [options, answerSlots] = await Promise.all([
    listQuestionOptions(db, row.id),
    listQuestionAnswerSlots(db, row.id),
  ]);
  return toQuestionJson(row, options, answerSlots, view);
}

// Parse a JSON request body with a zod schema. Throw 400 when the body
// is not valid JSON or fails the schema.
async function parseBody<T>(c: Context<Env>, schema: ZodType<T>): Promise<T> {
  const body = await c.req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw badRequest();
  }
  return parsed.data;
}

// Create one question in one worksheet of the authenticated user.
questions.post("/worksheets/:worksheetId/questions", async (c) => {
  const input = await parseBody(c, CreateQuestionInputSchema);

  const db = c.get("db");
  const worksheetId = c.req.param("worksheetId");

  // Only the owner may create questions. The worksheet must be active.
  const worksheetRow = await findActiveWorksheet(
    db,
    worksheetId,
    c.get("userId"),
  );
  if (!worksheetRow) {
    throw worksheetNotFound();
  }

  // Limit the number of active questions per worksheet.
  const count = await countActiveQuestions(db, worksheetId);
  if (count >= MAX_QUESTIONS_PER_WORKSHEET) {
    throw httpError(
      400,
      `A worksheet can hold at most ${MAX_QUESTIONS_PER_WORKSHEET} questions`,
    );
  }

  const id = crypto.randomUUID();
  const row = await insertQuestion(db, {
    id,
    worksheetId,
    position: input.position,
    questionType: input.questionType,
    promptText: input.promptText ?? null,
    promptImageUrl: input.promptImageUrl ?? null,
    points: input.points,
    options: (input.options ?? []).map((option) => ({
      id: crypto.randomUUID(),
      ...option,
    })),
    answerSlots: (input.answerSlots ?? []).map((slot) => ({
      id: crypto.randomUUID(),
      slotIndex: slot.slotIndex,
      slotLabel: slot.slotLabel ?? null,
      expectedAnswer: slot.expectedAnswer ?? null,
    })),
  });

  // The creator is the worksheet owner, so the response uses the owner
  // view with the answers.
  return c.json(await loadQuestionJson(db, row, "owner"), 201);
});

// List all active questions of one active worksheet. No pagination.
// Every authenticated user may read the list. The owner gets the owner
// view, every other user gets the student view.
questions.get("/worksheets/:worksheetId/questions", async (c) => {
  const db = c.get("db");
  const worksheetId = c.req.param("worksheetId");

  const worksheetRow = await findActiveWorksheetById(db, worksheetId);
  if (!worksheetRow) {
    throw worksheetNotFound();
  }

  const view: View = worksheetRow.userId === c.get("userId") ? "owner" : "student";
  const rows = await listActiveQuestions(db, worksheetId);
  const items = await Promise.all(
    rows.map((row) => loadQuestionJson(db, row, view)),
  );

  return c.json({ questions: items }, 200);
});

// Return one active question. Every authenticated user may read it. The
// owner gets the owner view, every other user gets the student view.
questions.get("/worksheets/:worksheetId/questions/:id", async (c) => {
  const db = c.get("db");
  const worksheetId = c.req.param("worksheetId");
  const id = c.req.param("id");

  const worksheetRow = await findActiveWorksheetById(db, worksheetId);
  if (!worksheetRow) {
    throw questionNotFound();
  }

  const row = await findActiveQuestion(db, worksheetId, id);
  if (!row) {
    throw questionNotFound();
  }

  const view: View = worksheetRow.userId === c.get("userId") ? "owner" : "student";
  return c.json(await loadQuestionJson(db, row, view), 200);
});

// Update one question. Only the worksheet owner may update it.
questions.patch("/worksheets/:worksheetId/questions/:id", async (c) => {
  const input = await parseBody(c, UpdateQuestionInputSchema);

  const db = c.get("db");
  const worksheetId = c.req.param("worksheetId");
  const id = c.req.param("id");

  // Only the owner may update questions. The worksheet must be active.
  const worksheetRow = await findActiveWorksheet(
    db,
    worksheetId,
    c.get("userId"),
  );
  if (!worksheetRow) {
    throw questionNotFound();
  }

  const row = await updateQuestion(db, { id, worksheetId, ...input });
  if (!row) {
    throw questionNotFound();
  }

  return c.json(await loadQuestionJson(db, row, "owner"), 200);
});

// Soft delete one question. Only the worksheet owner may delete it.
questions.delete("/worksheets/:worksheetId/questions/:id", async (c) => {
  const db = c.get("db");
  const worksheetId = c.req.param("worksheetId");
  const id = c.req.param("id");

  // Only the owner may delete questions. The worksheet must be active.
  const worksheetRow = await findActiveWorksheet(
    db,
    worksheetId,
    c.get("userId"),
  );
  if (!worksheetRow) {
    throw questionNotFound();
  }

  const row = await softDeleteQuestion(db, { id, worksheetId });
  if (!row) {
    throw questionNotFound();
  }

  return c.body(null, 204);
});

export default questions;
