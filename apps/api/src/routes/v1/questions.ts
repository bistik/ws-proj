/**
 * Version 1 of the questions REST endpoints.
 *
 * This app is mounted at /api/v1 by src/routes/v1/index.ts. The
 * endpoints are sub-resources of the worksheets:
 *   POST   /worksheets/{worksheetId}/questions
 *   GET    /worksheets/{worksheetId}/questions
 *   GET    /worksheets/{worksheetId}/questions/{id}
 *   PATCH  /worksheets/{worksheetId}/questions/{id}
 *   PATCH  /worksheets/{worksheetId}/questions/{id}/move
 *   DELETE /worksheets/{worksheetId}/questions/{id}
 *   POST   /worksheets/{worksheetId}/questions/{id}/options
 *   DELETE /worksheets/{worksheetId}/questions/{id}/options/{optionId}
 *   POST   /worksheets/{worksheetId}/questions/{id}/remix
 *
 * Every route requires a Better Auth session. Send the session cookie or
 * an Authorization bearer token. The session middleware of
 * src/routes/v1/session.ts authenticates the request before a handler
 * runs.
 *
 * The list and view endpoints have two views. The worksheet owner gets
 * the owner view with the answers: the is_correct flags of the options
 * and the expected answers of the answer slots. Every other
 * authenticated user gets the student view without the answers. The
 * mutation endpoints are restricted to the worksheet owner. A question
 * of another user's worksheet answers with 404. A delete is a soft
 * delete.
 *
 * Each route is a zod-openapi route. The zod schemas validate the input
 * and generate the OpenAPI document served at /api/openapi.json.
 */

import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import type { Db } from "../../db/db";
import {
  findActiveWorksheet,
  findActiveWorksheetById,
} from "../../db/worksheet/get-worksheet";
import {
  countActiveQuestions,
  findActiveQuestion,
  findMaxActiveOptionPosition,
  findMaxActivePosition,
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
  insertQuestionOption,
  softDeleteQuestion,
  softDeleteQuestionOption,
  swapQuestionPositions,
  updateQuestion,
  updateQuestionWithRelations,
  type InsertQuestionInput,
} from "../../db/question/mutate-question";
import {
  AddQuestionOptionInputSchema,
  CreateQuestionInputSchema,
  MoveQuestionInputSchema,
  OptionIdParamsSchema,
  QuestionIdParamsSchema,
  QuestionListSchema,
  QuestionOptionSchema,
  QuestionSchema,
  RemixQuestionInputSchema,
  type QuestionJson,
  type QuestionType,
  UpdateQuestionInputSchema,
  WorksheetIdParamsSchema,
} from "../../schemas/v1/question";
import { ErrorSchema } from "../../schemas/v1/worksheet";
import { insertLlmCall } from "../../db/llm-call/mutate-llm-call";
import {
  buildRemixMessages,
  DEFAULT_OPENCODE_BASE_URL,
  DEFAULT_OPENCODE_MODEL,
  runRemixAttempt,
  type RemixSource,
} from "../../utils/remix-question";
import { assertPermission, ownerScope, type Env } from "./session";

// The maximum number of active questions per worksheet. The number may
// change later.
const MAX_QUESTIONS_PER_WORKSHEET = 50;

// Same option limits as the create endpoint and the new question page.
const MAX_OPTIONS_PER_QUESTION = 20;
const MIN_SINGLE_CHOICE_OPTIONS = 2;

const questions = new OpenAPIHono<Env>();

// Both security schemes below are defined in src/routes/index.ts. One
// entry in the array means one allowed scheme. A request must satisfy
// bearerAuth or cookieAuth.
const security: Array<Record<string, string[]>> = [
  { bearerAuth: [] },
  { cookieAuth: [] },
];

// Throw 404. Used when a worksheet is missing, soft-deleted, or foreign.
// Every question endpoint uses this error for the same worksheet
// condition, so the body stays the same across the endpoints.
const worksheetNotFound = () => httpError(404, "Worksheet not found");

// Throw 404. Used when a question is missing, soft-deleted, or outside
// the given worksheet.
const questionNotFound = () => httpError(404, "Question not found");

// Throw 404. Used when an option is missing or soft-deleted on the
// given question.
const optionNotFound = () => httpError(404, "Option not found");

// Throw 400. Used when an add request would exceed the option cap.
const tooManyOptions = () =>
  httpError(
    400,
    `A question can hold at most ${MAX_OPTIONS_PER_QUESTION} options`,
  );

// Throw 400. Used when a single choice question would hold fewer than
// two active options.
const tooFewOptions = () =>
  httpError(
    400,
    `A single_choice question requires at least ${MIN_SINGLE_CHOICE_OPTIONS} options`,
  );

// Convert one option row to JSON for the owner view.
function toOptionJson(option: QuestionOptionRow) {
  return {
    id: option.id,
    label: option.label,
    position: option.position,
    isCorrect: option.isCorrect,
  };
}

// Which fields a response contains. The owner view contains the
// answers. The student view hides them.
type View = "owner" | "student";

// Convert one question with its options and answer slots to JSON. Do not
// expose deleted_at. It is an internal column for the soft delete. The
// database column question_type is plain text. The create endpoint
// validates the value, so the cast to QuestionType is safe.
function toQuestionJson(
  row: QuestionRow,
  options: QuestionOptionRow[],
  answerSlots: QuestionAnswerSlotRow[],
  view: View,
): QuestionJson {
  return {
    id: row.id,
    worksheetId: row.worksheetId,
    position: row.position,
    questionType: row.questionType as QuestionType,
    promptText: row.promptText,
    promptImageUrl: row.promptImageUrl,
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
      answerFormat: slot.answerFormat as QuestionJson["answerSlots"][number]["answerFormat"],
      fieldSize: slot.fieldSize as QuestionJson["answerSlots"][number]["fieldSize"],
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

// Throw 400. Used when the worksheet is published. The publish flag is
// the lock switch for the question set: the owner cannot create,
// update, or delete questions while it is set.
const worksheetPublished = () =>
  httpError(400, "The worksheet is published and its questions cannot change");

// Throw 400. Used when the worksheet already holds the maximum number
// of questions.
const tooManyQuestions = () =>
  httpError(
    400,
    `A worksheet can hold at most ${MAX_QUESTIONS_PER_WORKSHEET} questions`,
  );

// Throw 400. Used when the body sets a position that an active question
// of the worksheet already uses.
const duplicatePosition = () => httpError(400, "Position already in use");

// Throw 400. Used when the body sends answerSlots for a choice
// question. Choice questions have no answer slots.
const answerSlotsNotAllowed = () =>
  httpError(400, "Choice questions have no answer slots");

// Throw 400. Used when the body sends options for a text question.
// Text questions have no options.
const optionsNotAllowed = () =>
  httpError(400, "Text questions have no options");

// Throw 400. Used when a short_text question does not have exactly
// one answer slot.
const shortTextSlotCount = () =>
  httpError(400, "short_text questions require exactly one answer slot.");

// Throw 400. Used when the body does not list the active options of
// the question exactly once. The labels and correct marks are updated
// in place, so the body must match the option rows by id.
const invalidOptions = (reason: string) =>
  httpError(400, `Invalid options: ${reason}`);

// Throw 400. Used when the correct-option count does not match the
// question type. The rules are the same as in the create endpoint.
const invalidCorrectOptions = (message: string) => httpError(400, message);

// Throw 400. Used when the body does not list the active slots of the
// question exactly once. The slots are replaced as a whole, so the
// body must match them by slot_index.
const invalidAnswerSlots = (reason: string) =>
  httpError(400, `Invalid answer slots: ${reason}`);

// Detect a violation of the unique index of the active positions. D1
// reports the index columns, and drizzle wraps the D1 error in a
// DrizzleQueryError, so the check follows the cause chain.
function isPositionConflict(error: unknown): boolean {
  let current: unknown = error;
  while (current instanceof Error) {
    if (
      current.message.includes("UNIQUE constraint failed") &&
      current.message.includes("question.position")
    ) {
      return true;
    }
    current = current.cause;
  }
  return false;
}

// Question fields without the position. The create handler sets the
// position per attempt.
type CreateQuestionPayload = Omit<InsertQuestionInput, "position">;

// Insert a question with a server-assigned position and retry on a
// conflict. Two concurrent creates can read the same max, so the loser
// recomputes the max of the active rows and inserts one position later.
async function insertWithNextPosition(
  db: Db,
  payload: CreateQuestionPayload,
): Promise<QuestionRow> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const position =
      (await findMaxActivePosition(db, payload.worksheetId)) + 1;
    try {
      return await insertQuestion(db, { ...payload, position });
    } catch (error) {
      lastError = error;
      if (!isPositionConflict(error)) {
        throw error;
      }
    }
  }
  throw lastError;
}

// Insert a question at an explicit position. The position is the
// client's choice, so a conflict answers 400 instead of retrying.
async function insertAtExplicitPosition(
  db: Db,
  payload: CreateQuestionPayload,
  position: number,
): Promise<QuestionRow> {
  try {
    return await insertQuestion(db, { ...payload, position });
  } catch (error) {
    if (isPositionConflict(error)) {
      throw duplicatePosition();
    }
    throw error;
  }
}

const listQuestionsRoute = createRoute({
  method: "get",
  path: "/worksheets/{worksheetId}/questions",
  tags: ["questions"],
  summary: "List all questions of one worksheet",
  description:
    "No pagination. The questions are ordered by position. The " +
    "worksheet owner gets the owner view with the answers. Every other " +
    "authenticated user gets the student view without them.",
  security,
  request: { params: WorksheetIdParamsSchema },
  responses: {
    200: {
      description: "All active questions of the worksheet.",
      content: { "application/json": { schema: QuestionListSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Worksheet not found. The worksheet is unknown or soft-deleted.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

questions.openapi(listQuestionsRoute, async (c) => {
  const { worksheetId } = c.req.valid("param");

  const db = c.get("db");

  const worksheetRow = await findActiveWorksheetById(db, worksheetId);
  if (!worksheetRow) {
    throw worksheetNotFound();
  }

  const view: View =
    worksheetRow.userId === c.get("userId") || c.get("isAdmin")
      ? "owner"
      : "student";
  const rows = await listActiveQuestions(db, worksheetId);
  const items = await Promise.all(
    rows.map((row) => loadQuestionJson(db, row, view)),
  );

  return c.json({ questions: items }, 200);
});

const createQuestionRoute = createRoute({
  method: "post",
  path: "/worksheets/{worksheetId}/questions",
  tags: ["questions"],
  summary: "Create one question in an owned worksheet",
  description:
    "Requires the teacher or admin role on an owned worksheet. " +
    "Only the worksheet owner may create questions. Choice questions " +
    "require options. short_text requires exactly one answer slot. " +
    "multi_text requires at least one answer slot. A worksheet " +
    `can hold at most ${MAX_QUESTIONS_PER_WORKSHEET} active questions. ` +
    "The position is optional. When the body omits it, the API assigns " +
    "the largest active position of the worksheet plus 1. An explicit " +
    "position inserts at that exact position. Two active questions of " +
    "one worksheet cannot share a position. A published worksheet " +
    "rejects the create with 400. The response is the owner view with " +
    "the answers.",
  security,
  request: {
    params: WorksheetIdParamsSchema,
    body: {
      required: true,
      content: { "application/json": { schema: CreateQuestionInputSchema } },
    },
  },
  responses: {
    201: {
      description: "The question was created.",
      content: { "application/json": { schema: QuestionSchema } },
    },
    400: {
      description:
        "The body fails validation: a missing field, an invalid question " +
        "type, a choice question without options, a short_text question " +
        "without exactly one answer slot, a multi_text question without " +
        "answer slots, more than 20 options, more than 20 answer slots, a " +
        "position that an active question already uses, the worksheet " +
        "already holds 50 questions, or the worksheet is published.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Worksheet not found. The worksheet is unknown, soft-deleted, or " +
        "owned by another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

questions.openapi(createQuestionRoute, async (c) => {
  assertPermission(c, { question: ["create"] });
  const input = c.req.valid("json");
  const { worksheetId } = c.req.valid("param");

  const db = c.get("db");

  // Only the owner may create questions. The worksheet must be active.
  const worksheetRow = await findActiveWorksheet(
    db,
    worksheetId,
    ownerScope(c),
  );
  if (!worksheetRow) {
    throw worksheetNotFound();
  }

  // The publish flag locks the question set.
  if (worksheetRow.isPublished) {
    throw worksheetPublished();
  }

  // Limit the number of active questions per worksheet.
  const count = await countActiveQuestions(db, worksheetId);
  if (count >= MAX_QUESTIONS_PER_WORKSHEET) {
    throw tooManyQuestions();
  }

  // The question fields. The position is set per insert attempt: a
  // server-assigned position retries, an explicit position answers 400
  // on a conflict.
  const payload: CreateQuestionPayload = {
    id: crypto.randomUUID(),
    worksheetId,
    questionType: input.questionType,
    promptText: input.promptText ?? null,
    promptImageUrl: input.promptImageUrl ?? null,
    options: (input.options ?? []).map((option) => ({
      id: crypto.randomUUID(),
      ...option,
    })),
    answerSlots: (input.answerSlots ?? []).map((slot) => ({
      id: crypto.randomUUID(),
      slotIndex: slot.slotIndex,
      slotLabel: slot.slotLabel ?? null,
      expectedAnswer: slot.expectedAnswer ?? null,
      answerFormat: slot.answerFormat ?? "text",
      fieldSize: slot.fieldSize ?? "medium",
    })),
  };

  const row =
    input.position === undefined
      ? await insertWithNextPosition(db, payload)
      : await insertAtExplicitPosition(db, payload, input.position);

  // The creator is the worksheet owner, so the response uses the owner
  // view with the answers.
  return c.json(await loadQuestionJson(db, row, "owner"), 201);
});

// Write one audit row. A failed audit write is logged and does not fail
// the request.
async function writeRemixAudit(
  db: Db,
  input: Parameters<typeof insertLlmCall>[1],
) {
  try {
    await insertLlmCall(db, input);
  } catch (error) {
    console.error("[Error] Failed to write llm_call audit row:", error);
  }
}

const remixQuestionRoute = createRoute({
  method: "post",
  path: "/worksheets/{worksheetId}/questions/{id}/remix",
  tags: ["questions"],
  summary: "Create a remixed copy of one question of an owned worksheet",
  description:
    "Requires the teacher or admin role on an owned worksheet. " +
    "Only the worksheet owner may remix questions. The source question " +
    "must not have an image. The worksheet must be unpublished and hold " +
    "fewer than 50 active questions. The API calls the LLM, validates " +
    "the output, and retries once on invalid output. The response is the " +
    "new question in the owner view.",
  security,
  request: {
    params: WorksheetIdParamsSchema.extend(QuestionIdParamsSchema.shape),
    body: {
      required: true,
      content: { "application/json": { schema: RemixQuestionInputSchema } },
    },
  },
  responses: {
    201: {
      description: "The remixed question was created.",
      content: { "application/json": { schema: QuestionSchema } },
    },
    400: {
      description:
        "The body fails validation, the worksheet is published, the " +
        "source question has an image, or the worksheet holds 50 questions.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Worksheet not found. The worksheet is unknown, soft-deleted, or " +
        "owned by another user. Question not found. The question is " +
        "unknown, soft-deleted, or outside the given worksheet.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    502: {
      description: "The LLM could not remix the question.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

questions.openapi(remixQuestionRoute, async (c) => {
  assertPermission(c, { question: ["create"] });
  const input = c.req.valid("json");
  const { worksheetId, id } = c.req.valid("param");
  const db = c.get("db");
  const userId = c.get("userId");
  // The audit row records the actor, not the worksheet owner.

  const worksheetRow = await findActiveWorksheet(
    db,
    worksheetId,
    ownerScope(c),
  );
  if (!worksheetRow) {
    throw worksheetNotFound();
  }
  if (worksheetRow.isPublished) {
    throw worksheetPublished();
  }

  const sourceRow = await findActiveQuestion(db, worksheetId, id);
  if (!sourceRow) {
    throw questionNotFound();
  }
  if (sourceRow.promptImageUrl) {
    throw httpError(400, "Image questions cannot be remixed");
  }

  const count = await countActiveQuestions(db, worksheetId);
  if (count >= MAX_QUESTIONS_PER_WORKSHEET) {
    throw tooManyQuestions();
  }

  const [sourceOptions, sourceAnswerSlots] = await Promise.all([
    listQuestionOptions(db, id),
    listQuestionAnswerSlots(db, id),
  ]);
  const source: RemixSource = {
    row: sourceRow,
    options: sourceOptions,
    answerSlots: sourceAnswerSlots,
  };
  const messages = buildRemixMessages(source, input);
  const model = c.env.OPENCODE_MODEL || DEFAULT_OPENCODE_MODEL;
  const baseURL = c.env.OPENCODE_BASE_URL || DEFAULT_OPENCODE_BASE_URL;
  const session = `ws-proj-remix-${id}`;

  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await runRemixAttempt({
      apiKey: c.env.OPENCODE_API_KEY,
      model,
      baseURL,
      session,
      messages,
      source,
    });

    if (result.ok && result.question) {
      const row = await insertWithNextPosition(db, {
        id: crypto.randomUUID(),
        worksheetId,
        questionType: result.question.questionType,
        promptText: result.question.promptText,
        promptImageUrl: result.question.promptImageUrl,
        options: result.question.options.map((option) => ({
          id: crypto.randomUUID(),
          ...option,
        })),
        answerSlots: result.question.answerSlots.map((slot) => ({
          id: crypto.randomUUID(),
          ...slot,
        })),
      });
      await writeRemixAudit(db, {
        id: crypto.randomUUID(),
        userId,
        kind: "question_remix",
        worksheetId,
        sourceQuestionId: id,
        resultQuestionId: row.id,
        model,
        status: result.status,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        durationMs: result.durationMs,
      });
      return c.json(await loadQuestionJson(db, row, "owner"), 201);
    }

    await writeRemixAudit(db, {
      id: crypto.randomUUID(),
      userId,
      kind: "question_remix",
      worksheetId,
      sourceQuestionId: id,
      resultQuestionId: null,
      model,
      status: result.status,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      durationMs: result.durationMs,
    });

    if (result.status === "invalid_output" && attempt === 0) {
      continue;
    }
    throw httpError(502, "The LLM could not remix the question");
  }
  throw httpError(502, "The LLM could not remix the question");
});

const getQuestionRoute = createRoute({
  method: "get",
  path: "/worksheets/{worksheetId}/questions/{id}",
  tags: ["questions"],
  summary: "Return one question",
  description:
    "The worksheet owner gets the owner view with the answers. Every " +
    "other authenticated user gets the student view without them.",
  security,
  request: {
    params: WorksheetIdParamsSchema.extend(QuestionIdParamsSchema.shape),
  },
  responses: {
    200: {
      description: "The question.",
      content: { "application/json": { schema: QuestionSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Worksheet not found. The worksheet is unknown or soft-deleted. " +
        "Question not found. The question is unknown, soft-deleted, or " +
        "outside the given worksheet.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

questions.openapi(getQuestionRoute, async (c) => {
  const { worksheetId, id } = c.req.valid("param");

  const db = c.get("db");

  const worksheetRow = await findActiveWorksheetById(db, worksheetId);
  if (!worksheetRow) {
    throw worksheetNotFound();
  }

  const row = await findActiveQuestion(db, worksheetId, id);
  if (!row) {
    throw questionNotFound();
  }

  const view: View =
    worksheetRow.userId === c.get("userId") || c.get("isAdmin")
      ? "owner"
      : "student";
  return c.json(await loadQuestionJson(db, row, view), 200);
});

const patchQuestionRoute = createRoute({
  method: "patch",
  path: "/worksheets/{worksheetId}/questions/{id}",
  tags: ["questions"],
  summary: "Update one question of an owned worksheet",
  description:
    "Requires the teacher or admin role on an owned worksheet. " +
    "Only the worksheet owner may update questions. The scalar fields " +
    "change. A text question (short_text, multi_text) also accepts " +
    "answerSlots: short_text requires exactly one slot, and multi_text " +
    "requires at least one. The body must list every active slot of " +
    "the question, keyed by slot_index. The update writes the slot label, " +
    "the expected answer, answerFormat, and fieldSize of the matched " +
    "slot rows. slot_index, " +
    "question_id, and created_at stay unchanged. A choice question " +
    "rejects answerSlots with 400. A choice question " +
    "(single_choice, multiple_choice) also accepts options: the body " +
    "must list every active option of the question, keyed by id, " +
    "except the ids in removedOptionIds. The update writes the label " +
    "and the correct mark of the matched option rows. newOptions " +
    "inserts new options at the next positions, and removedOptionIds " +
    "soft-deletes options in the same atomic update. Reordering is " +
    "not supported. id, position, question_id, and created_at stay " +
    "unchanged. A text question rejects options, newOptions, and " +
    "removedOptionIds with 400. The " +
    "correct-mark rules are the same as in the create endpoint: " +
    "exactly one correct option on a single_choice question, at " +
    "least one on a multiple_choice question. A published worksheet " +
    "rejects the update with 400. The API does not " +
    "regrade: already submitted answers keep their recorded result " +
    "in question_submission_answer and " +
    "question_submission_option, also after a correct mark change. " +
    "The response is the owner view with the answers.",
  security,
  request: {
    params: WorksheetIdParamsSchema.extend(QuestionIdParamsSchema.shape),
    body: {
      required: true,
      content: { "application/json": { schema: UpdateQuestionInputSchema } },
    },
  },
  responses: {
    200: {
      description: "The question after the update.",
      content: { "application/json": { schema: QuestionSchema } },
    },
    400: {
      description:
        "The body fails validation: a negative position, an invalid " +
        "field type, a short_text answerSlots " +
        "body without exactly one slot, an answerSlots body that does " +
        "not list every active slot of a text question exactly " +
        "once, an unknown slot_index, answerSlots on a choice " +
        "question, an options body that does not list every active " +
        "option of a choice question exactly once, an unknown or " +
        "duplicate option id, an empty option label, more than 20 " +
        "final options, a single_choice question with fewer than 2 " +
        "final options, a correct-mark count that does not match the " +
        "question type, options on a text question, a position that " +
        "an active question already uses, or the worksheet is published.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Worksheet not found. The worksheet is unknown, soft-deleted, or " +
        "owned by another user. Question not found. The question is " +
        "unknown, soft-deleted, or outside the given worksheet.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

questions.openapi(patchQuestionRoute, async (c) => {
  assertPermission(c, { question: ["update"] });
  const input = c.req.valid("json");
  const { worksheetId, id } = c.req.valid("param");

  const db = c.get("db");

  // Only the owner may update questions. The worksheet must be active.
  const worksheetRow = await findActiveWorksheet(
    db,
    worksheetId,
    ownerScope(c),
  );
  if (!worksheetRow) {
    throw worksheetNotFound();
  }

  // The publish flag locks the question set.
  if (worksheetRow.isPublished) {
    throw worksheetPublished();
  }

  const row = await findActiveQuestion(db, worksheetId, id);
  if (!row) {
    throw questionNotFound();
  }

  // The answer slots are replaceable as a whole. The body must list
  // every active slot of the question exactly once, keyed by
  // slot_index. A choice question rejects answerSlots with 400.
  const {
    answerSlots,
    options,
    newOptions,
    removedOptionIds,
    ...scalarInput
  } = input;
  let activeSlots: QuestionAnswerSlotRow[] = [];
  if (answerSlots !== undefined) {
    if (
      row.questionType === "single_choice" ||
      row.questionType === "multiple_choice"
    ) {
      throw answerSlotsNotAllowed();
    }
    if (row.questionType === "short_text" && answerSlots.length !== 1) {
      throw shortTextSlotCount();
    }
    activeSlots = await listQuestionAnswerSlots(db, id);
    const activeIndexes = new Set(activeSlots.map((slot) => slot.slotIndex));
    const bodyIndexes = new Set<number>();
    for (const slot of answerSlots) {
      if (!activeIndexes.has(slot.slotIndex)) {
        throw invalidAnswerSlots("unknown slot_index");
      }
      if (bodyIndexes.has(slot.slotIndex)) {
        throw invalidAnswerSlots("duplicate slot_index");
      }
      bodyIndexes.add(slot.slotIndex);
    }
    if (bodyIndexes.size !== activeIndexes.size) {
      throw invalidAnswerSlots("the body must list every active slot");
    }
  }

  // Options update in place and add or remove in the same batch. The
  // body must list every active option outside removedOptionIds once.
  const hasOptionMutation =
    options !== undefined ||
    newOptions !== undefined ||
    removedOptionIds !== undefined;
  let optionInput:
    | Array<{ id: string; label: string; isCorrect: boolean }>
    | undefined;
  let newOptionInput:
    | Array<{ id: string; label: string; position: number; isCorrect: boolean }>
    | undefined;
  if (hasOptionMutation) {
    if (
      row.questionType === "short_text" ||
      row.questionType === "multi_text"
    ) {
      throw optionsNotAllowed();
    }
    const activeOptions = await listQuestionOptions(db, id);
    const activeIds = new Set(activeOptions.map((option) => option.id));
    const removedIds = new Set<string>();
    for (const removedId of removedOptionIds ?? []) {
      if (!activeIds.has(removedId)) {
        throw invalidOptions("unknown option id");
      }
      if (removedIds.has(removedId)) {
        throw invalidOptions("duplicate option id");
      }
      removedIds.add(removedId);
    }
    const remainingOptions = activeOptions.filter(
      (option) => !removedIds.has(option.id),
    );
    let finalCorrectMarks: boolean[];
    if (options !== undefined) {
      const remainingIds = new Set(
        remainingOptions.map((option) => option.id),
      );
      const bodyIds = new Set<string>();
      for (const option of options) {
        if (!remainingIds.has(option.id)) {
          throw invalidOptions("unknown option id");
        }
        if (bodyIds.has(option.id)) {
          throw invalidOptions("duplicate option id");
        }
        bodyIds.add(option.id);
      }
      if (bodyIds.size !== remainingIds.size) {
        throw invalidOptions("the body must list every active option");
      }
      optionInput = options.map((option) => ({
        id: option.id,
        label: option.label,
        isCorrect: option.isCorrect,
      }));
      finalCorrectMarks = options.map((option) => option.isCorrect);
    } else {
      finalCorrectMarks = remainingOptions.map((option) => option.isCorrect);
    }
    finalCorrectMarks.push(
      ...(newOptions ?? []).map((option) => option.isCorrect),
    );

    const finalCount =
      remainingOptions.length + (newOptions?.length ?? 0);
    if (finalCount > MAX_OPTIONS_PER_QUESTION) {
      throw tooManyOptions();
    }
    if (
      row.questionType === "single_choice" &&
      finalCount < MIN_SINGLE_CHOICE_OPTIONS
    ) {
      throw tooFewOptions();
    }
    const correctCount = finalCorrectMarks.filter(Boolean).length;
    if (row.questionType === "single_choice" && correctCount !== 1) {
      throw invalidCorrectOptions(
        "single_choice questions require exactly one correct option.",
      );
    }
    if (row.questionType === "multiple_choice" && correctCount < 1) {
      throw invalidCorrectOptions(
        "multiple_choice questions require at least one correct option.",
      );
    }
    if (newOptions && newOptions.length > 0) {
      const maxPosition = await findMaxActiveOptionPosition(db, id);
      newOptionInput = newOptions.map((option, index) => ({
        id: crypto.randomUUID(),
        label: option.label,
        position: maxPosition + index + 1,
        isCorrect: option.isCorrect,
      }));
    }
  }

  // A changed position must not collide with an active question of the
  // worksheet. The unique index reports the collision as an error.
  // The scalar write, the slot writes, and the option writes run in
  // one D1 batch, so they commit together or not at all.
  const activeSlotsByIndex = new Map(
    activeSlots.map((slot) => [slot.slotIndex, slot]),
  );
  const slotInput =
    answerSlots === undefined
      ? undefined
      : answerSlots.map((slot) => ({
          slotIndex: slot.slotIndex,
          slotLabel: slot.slotLabel ?? null,
          expectedAnswer: slot.expectedAnswer ?? null,
          answerFormat:
            slot.answerFormat ??
            activeSlotsByIndex.get(slot.slotIndex)?.answerFormat ??
            "text",
          fieldSize:
            slot.fieldSize ??
            activeSlotsByIndex.get(slot.slotIndex)?.fieldSize ??
            "medium",
        }));
  let updated: QuestionRow | undefined;
  try {
    if (slotInput === undefined && !hasOptionMutation) {
      updated = await updateQuestion(db, { id, worksheetId, ...scalarInput });
    } else {
      updated = await updateQuestionWithRelations(
        db,
        { id, worksheetId, ...scalarInput },
        slotInput ?? [],
        optionInput ?? [],
        newOptionInput ?? [],
        removedOptionIds ?? [],
      );
    }
  } catch (error) {
    if (isPositionConflict(error)) {
      throw duplicatePosition();
    }
    throw error;
  }
  if (!updated) {
    throw questionNotFound();
  }

  return c.json(await loadQuestionJson(db, updated, "owner"), 200);
});

const moveQuestionRoute = createRoute({
  method: "patch",
  path: "/worksheets/{worksheetId}/questions/{id}/move",
  tags: ["questions"],
  summary: "Move one question of an owned worksheet one step",
  description:
    "Requires the teacher or admin role on an owned worksheet. " +
    "Only the worksheet owner may move questions. The request swaps " +
    "the position of the question with the adjacent active question " +
    "in the given direction. Soft-deleted questions are ignored. The " +
    "swap keeps every other field unchanged and runs in one atomic " +
    "batch. A published worksheet rejects the move with 400. The " +
    "response is the moved question in the owner view.",
  security,
  request: {
    params: WorksheetIdParamsSchema.extend(QuestionIdParamsSchema.shape),
    body: {
      required: true,
      content: { "application/json": { schema: MoveQuestionInputSchema } },
    },
  },
  responses: {
    200: {
      description: "The question after the move.",
      content: { "application/json": { schema: QuestionSchema } },
    },
    400: {
      description:
        "The body fails validation: a missing or invalid direction. " +
        "Question is already at the top or bottom. The worksheet is " +
        "published.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Worksheet not found. The worksheet is unknown, soft-deleted, or " +
        "owned by another user. Question not found. The question is " +
        "unknown, soft-deleted, or outside the given worksheet.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

questions.openapi(moveQuestionRoute, async (c) => {
  assertPermission(c, { question: ["update"] });
  const input = c.req.valid("json");
  const { worksheetId, id } = c.req.valid("param");

  const db = c.get("db");

  // Only the owner may move questions. The worksheet must be active.
  const worksheetRow = await findActiveWorksheet(
    db,
    worksheetId,
    ownerScope(c),
  );
  if (!worksheetRow) {
    throw worksheetNotFound();
  }

  // The publish flag locks the question set.
  if (worksheetRow.isPublished) {
    throw worksheetPublished();
  }

  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const active = await listActiveQuestions(db, worksheetId);
    const targetIndex = active.findIndex((row) => row.id === id);
    if (targetIndex === -1) {
      throw questionNotFound();
    }
    const adjacentIndex =
      input.direction === "up" ? targetIndex - 1 : targetIndex + 1;
    if (adjacentIndex < 0 || adjacentIndex >= active.length) {
      throw httpError(
        400,
        input.direction === "up"
          ? "Question is already at the top"
          : "Question is already at the bottom",
      );
    }
    const target = active[targetIndex];
    const adjacent = active[adjacentIndex];
    const temporaryPosition = active[active.length - 1].position + 1;
    try {
      const updated = await swapQuestionPositions(db, {
        worksheetId,
        targetId: target.id,
        targetPosition: target.position,
        adjacentId: adjacent.id,
        adjacentPosition: adjacent.position,
        temporaryPosition,
      });
      if (!updated) {
        throw questionNotFound();
      }
      return c.json(await loadQuestionJson(db, updated, "owner"), 200);
    } catch (error) {
      lastError = error;
      if (!isPositionConflict(error)) {
        throw error;
      }
    }
  }
  throw lastError;
});

const deleteQuestionRoute = createRoute({
  method: "delete",
  path: "/worksheets/{worksheetId}/questions/{id}",
  tags: ["questions"],
  summary: "Soft delete one question of an owned worksheet",
  description:
    "Requires the teacher or admin role on an owned worksheet. " +
    "Only the worksheet owner may delete questions. Sets deleted_at. " +
    "The question disappears from all responses. The delete finishes " +
    "submissions whose active questions are all answered. A published " +
    "worksheet rejects the delete with 400.",
  security,
  request: {
    params: WorksheetIdParamsSchema.extend(QuestionIdParamsSchema.shape),
  },
  responses: {
    204: { description: "The question was deleted. The body is empty." },
    400: {
      description: "The worksheet is published.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Worksheet not found. The worksheet is unknown, soft-deleted, or " +
        "owned by another user. Question not found. The question is " +
        "unknown, soft-deleted, or outside the given worksheet.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

questions.openapi(deleteQuestionRoute, async (c) => {
  assertPermission(c, { question: ["delete"] });
  const { worksheetId, id } = c.req.valid("param");

  const db = c.get("db");

  // Only the owner may delete questions. The worksheet must be active.
  const worksheetRow = await findActiveWorksheet(
    db,
    worksheetId,
    ownerScope(c),
  );
  if (!worksheetRow) {
    throw worksheetNotFound();
  }

  // The publish flag locks the question set.
  if (worksheetRow.isPublished) {
    throw worksheetPublished();
  }

  const row = await softDeleteQuestion(db, { id, worksheetId });
  if (!row) {
    throw questionNotFound();
  }

  return c.body(null, 204);
});

const addQuestionOptionRoute = createRoute({
  method: "post",
  path: "/worksheets/{worksheetId}/questions/{id}/options",
  tags: ["questions"],
  summary: "Add one option to a choice question of an owned worksheet",
  description:
    "Requires the teacher or admin role on an owned worksheet. " +
    "Only the worksheet owner may add options. The option gets the " +
    "next position, max(position) + 1. A question holds at most 20 " +
    "active options. A single_choice question keeps exactly one " +
    "correct option. Text questions reject options with 400. A " +
    "published worksheet rejects the add with 400. The response is " +
    "the option in the owner view.",
  security,
  request: {
    params: WorksheetIdParamsSchema.extend(QuestionIdParamsSchema.shape),
    body: {
      required: true,
      content: {
        "application/json": { schema: AddQuestionOptionInputSchema },
      },
    },
  },
  responses: {
    201: {
      description: "The option was created.",
      content: { "application/json": { schema: QuestionOptionSchema } },
    },
    400: {
      description:
        "The body fails validation: an empty label, a text question, " +
        "more than 20 options, a single_choice correct-mark count " +
        "other than one, or the worksheet is published.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Worksheet not found. The worksheet is unknown, soft-deleted, or " +
        "owned by another user. Question not found. The question is " +
        "unknown, soft-deleted, or outside the given worksheet.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

questions.openapi(addQuestionOptionRoute, async (c) => {
  assertPermission(c, { question: ["update"] });
  const input = c.req.valid("json");
  const { worksheetId, id } = c.req.valid("param");

  const db = c.get("db");

  // Only the owner may add options. The worksheet must be active.
  const worksheetRow = await findActiveWorksheet(
    db,
    worksheetId,
    ownerScope(c),
  );
  if (!worksheetRow) {
    throw worksheetNotFound();
  }

  // The publish flag locks the question set.
  if (worksheetRow.isPublished) {
    throw worksheetPublished();
  }

  const row = await findActiveQuestion(db, worksheetId, id);
  if (!row) {
    throw questionNotFound();
  }

  if (
    row.questionType === "short_text" ||
    row.questionType === "multi_text"
  ) {
    throw optionsNotAllowed();
  }

  const options = await listQuestionOptions(db, id);
  if (options.length >= MAX_OPTIONS_PER_QUESTION) {
    throw tooManyOptions();
  }

  const correctCount =
    options.filter((option) => option.isCorrect).length +
    (input.isCorrect ? 1 : 0);
  if (row.questionType === "single_choice" && correctCount !== 1) {
    throw invalidCorrectOptions(
      "single_choice questions require exactly one correct option.",
    );
  }
  if (row.questionType === "multiple_choice" && correctCount < 1) {
    throw invalidCorrectOptions(
      "multiple_choice questions require at least one correct option.",
    );
  }

  const position = (await findMaxActiveOptionPosition(db, id)) + 1;
  const option = await insertQuestionOption(db, {
    id: crypto.randomUUID(),
    questionId: id,
    label: input.label,
    position,
    isCorrect: input.isCorrect,
  });

  return c.json(toOptionJson(option), 201);
});

const deleteQuestionOptionRoute = createRoute({
  method: "delete",
  path: "/worksheets/{worksheetId}/questions/{id}/options/{optionId}",
  tags: ["questions"],
  summary: "Soft delete one option of a choice question of an owned worksheet",
  description:
    "Requires the teacher or admin role on an owned worksheet. " +
    "Only the worksheet owner may delete options. Sets deleted_at and " +
    "keeps the row, so past submissions keep their reference. The " +
    "option disappears from the active option list and the question " +
    "response. A single_choice question keeps at least 2 active " +
    "options. The delete rejects with 400 when it would leave a " +
    "choice question without a correct option. Text questions reject " +
    "option deletes with 400. A published worksheet rejects the " +
    "delete with 400.",
  security,
  request: {
    params: WorksheetIdParamsSchema.extend(QuestionIdParamsSchema.shape).extend(
      OptionIdParamsSchema.shape,
    ),
  },
  responses: {
    204: { description: "The option was deleted. The body is empty." },
    400: {
      description:
        "The option is the only correct option, the last option above " +
        "the single_choice minimum, the question is a text question, " +
        "or the worksheet is published.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Worksheet not found. The worksheet is unknown, soft-deleted, or " +
        "owned by another user. Question not found. The question is " +
        "unknown, soft-deleted, or outside the given worksheet. Option " +
        "not found. The option is unknown, soft-deleted, or outside the " +
        "given question.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

questions.openapi(deleteQuestionOptionRoute, async (c) => {
  assertPermission(c, { question: ["update"] });
  const { worksheetId, id, optionId } = c.req.valid("param");

  const db = c.get("db");

  // Only the owner may delete options. The worksheet must be active.
  const worksheetRow = await findActiveWorksheet(
    db,
    worksheetId,
    ownerScope(c),
  );
  if (!worksheetRow) {
    throw worksheetNotFound();
  }

  // The publish flag locks the question set.
  if (worksheetRow.isPublished) {
    throw worksheetPublished();
  }

  const row = await findActiveQuestion(db, worksheetId, id);
  if (!row) {
    throw questionNotFound();
  }

  if (
    row.questionType === "short_text" ||
    row.questionType === "multi_text"
  ) {
    throw optionsNotAllowed();
  }

  const options = await listQuestionOptions(db, id);
  const target = options.find((option) => option.id === optionId);
  if (!target) {
    throw optionNotFound();
  }

  if (
    row.questionType === "single_choice" &&
    options.length <= MIN_SINGLE_CHOICE_OPTIONS
  ) {
    throw tooFewOptions();
  }

  // The delete must keep the correct-option rule: exactly one correct
  // option for single_choice, at least one for multiple_choice.
  if (target.isCorrect) {
    const correctCount = options.filter((option) => option.isCorrect).length;
    if (correctCount <= 1) {
      throw invalidCorrectOptions(
        row.questionType === "single_choice"
          ? "single_choice questions require exactly one correct option."
          : "multiple_choice questions require at least one correct option.",
      );
    }
  }

  const deleted = await softDeleteQuestionOption(db, {
    id: optionId,
    questionId: id,
  });
  if (!deleted) {
    throw optionNotFound();
  }

  return c.body(null, 204);
});

export default questions;
