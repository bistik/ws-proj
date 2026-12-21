import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

/**
 * Tests for the one-time graded answer endpoint of issue #188.
 * The route grades and locks one answer per question.
 */

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

type QuestionOption = {
  id: string;
  label: string;
  position: number;
};

type AnswerSlot = {
  id: string;
  slotIndex: number;
  slotLabel: string | null;
};

type Question = {
  id: string;
  worksheetId: string;
  position: number;
  questionType: string;
  promptText: string | null;
  promptImageUrl: string | null;
  points: number;
  options: QuestionOption[];
  answerSlots: AnswerSlot[];
};

type SubmissionHeader = {
  id: string;
  worksheetId: string;
  userId: string;
  status: string;
};

type AnswerRow = {
  slotId: string;
  answerText: string;
  isSlotCorrect: boolean | null;
};

type AnswerDetail = {
  selectedOptionIds: string[];
  answers: AnswerRow[];
  isCorrect: boolean | null;
  scoreAwarded: number | null;
  correctOptionIds: string[];
  expectedAnswers: Array<{
    slotId: string;
    expectedAnswer: string | null;
  }>;
};

type AnswerQuestion = {
  id: string;
  position: number;
  questionType: string;
  promptText: string | null;
  promptImageUrl: string | null;
  points: number;
  options: QuestionOption[];
  answerSlots: AnswerSlot[];
  answer: AnswerDetail;
};

type ProgressTally = {
  totalScore: number;
  maxScore: number;
  correctCount: number;
  answeredCount: number;
  questionCount: number;
};

type EarnedBadge = {
  id: string;
  badgeId: string;
  title: string;
  url: string;
  earnedAt: string;
};

type AnswerResponse = {
  question: AnswerQuestion;
  progress: ProgressTally;
  earnedBadges: EarnedBadge[];
};

type Badge = {
  id: string;
  title: string;
  url: string;
  userId: string;
};

type HeaderRow = {
  id: string;
  userId: string;
  status: string;
  submittedAt: number | null;
  gradedAt: number | null;
};

type QuestionSubmissionRow = {
  id: string;
  scoreAwarded: number | null;
  isCorrect: number | null;
};

// Small 1x1 PNG file for multipart badge create requests.
const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function pngFile() {
  const bytes = Uint8Array.from(atob(PNG_BASE64), (char) => char.charCodeAt(0));
  return new File([bytes], "badge.png", { type: "image/png" });
}

// Convert unix seconds to an ISO date string.
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

// Build a JSON request with a trusted Origin header.
function jsonRequest(path: string, method: string, body?: unknown) {
  return new Request(`${BASE_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Origin: ORIGIN,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// Build an authenticated JSON request with a bearer token.
function authRequest(
  path: string,
  method: string,
  token: string,
  body?: unknown,
) {
  return new Request(`${BASE_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Origin: ORIGIN,
      Authorization: `Bearer ${token}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// Sign up a user. Return the bearer token and the user id.
async function signUp() {
  const email = `test-${crypto.randomUUID()}@example.com`;
  const res = await app.request(
    jsonRequest("/api/auth/sign-up/email", "POST", {
      name: "Test User",
      email,
      password: "password123",
    }),
    undefined,
    env,
  );
  expect(res.status, "sign-up must succeed").toBe(200);
  const body = await res.json<{ token: string; user: { id: string } }>();
  return { token: body.token, userId: body.user.id };
}

// Create one worksheet for the given user.
async function createWorksheet(token: string, title: string) {
  const res = await app.request(
    authRequest("/api/v1/worksheets", "POST", token, { title }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/worksheets must create").toBe(201);
  return res.json<{ id: string; title: string }>();
}

// Soft delete one worksheet as its owner.
async function deleteWorksheet(token: string, worksheetId: string) {
  const res = await app.request(
    authRequest(`/api/v1/worksheets/${worksheetId}`, "DELETE", token),
    undefined,
    env,
  );
  expect(res.status, "DELETE /api/v1/worksheets/{id} must delete").toBe(204);
}

// Create one question and return the response body.
async function createQuestion(
  token: string,
  worksheetId: string,
  body: unknown,
) {
  const res = await app.request(
    authRequest(
      `/api/v1/worksheets/${worksheetId}/questions`,
      "POST",
      token,
      body,
    ),
    undefined,
    env,
  );
  expect(res.status, "POST questions must create the question").toBe(201);
  return res.json<Question>();
}

// Create one single choice question with the given labels in order.
async function createSingleChoice(
  token: string,
  worksheetId: string,
  position: number,
  points: number,
  labels: string[],
  correctLabel: string,
) {
  return createQuestion(token, worksheetId, {
    position,
    questionType: "single_choice",
    promptText: `Prompt ${position}`,
    promptImageUrl: null,
    points,
    options: labels.map((label, index) => ({
      label,
      position: index + 1,
      isCorrect: label === correctLabel,
    })),
  });
}

// Create one multiple choice question with two correct options.
async function createMultipleChoice(
  token: string,
  worksheetId: string,
  position: number,
  points: number,
) {
  return createQuestion(token, worksheetId, {
    position,
    questionType: "multiple_choice",
    promptText: "Pick the prime numbers",
    promptImageUrl: null,
    points,
    options: [
      { label: "2", position: 1, isCorrect: true },
      { label: "4", position: 2, isCorrect: false },
      { label: "5", position: 3, isCorrect: true },
    ],
  });
}

// Create one short text question with one answer slot.
async function createShortText(
  token: string,
  worksheetId: string,
  position: number,
  expectedAnswer: string,
  points: number,
) {
  return createQuestion(token, worksheetId, {
    position,
    questionType: "short_text",
    promptText: `Prompt ${position}`,
    promptImageUrl: null,
    points,
    answerSlots: [{ slotIndex: 1, slotLabel: "Answer", expectedAnswer }],
  });
}

// Soft delete one question as the worksheet owner.
async function deleteQuestion(
  token: string,
  worksheetId: string,
  questionId: string,
) {
  const res = await app.request(
    authRequest(
      `/api/v1/worksheets/${worksheetId}/questions/${questionId}`,
      "DELETE",
      token,
    ),
    undefined,
    env,
  );
  expect(res.status, "DELETE question must return 204").toBe(204);
}

// Return the id of one option by label.
function optionId(question: Question, label: string) {
  const option = question.options.find((row) => row.label === label);
  if (!option) {
    throw new Error(`Question ${question.id} has no option ${label}`);
  }
  return option.id;
}

// Return the id of one answer slot by index.
function slotId(question: Question, slotIndex: number) {
  const slot = question.answerSlots.find((row) => row.slotIndex === slotIndex);
  if (!slot) {
    throw new Error(`Question ${question.id} has no slot ${slotIndex}`);
  }
  return slot.id;
}

// Path of the one-time answer endpoint.
const answerPath = (worksheetId: string, questionId: string) =>
  `/api/v1/worksheets/${worksheetId}/questions/${questionId}/answer`;

// Send one answer request with a bearer token.
function postAnswer(
  token: string,
  worksheetId: string,
  questionId: string,
  body: unknown,
) {
  return app.request(
    authRequest(answerPath(worksheetId, questionId), "POST", token, body),
    undefined,
    env,
  );
}

// Start one submission as the learner.
async function startSubmission(token: string, worksheetId: string) {
  const res = await app.request(
    authRequest(
      `/api/v1/worksheets/${worksheetId}/submissions`,
      "POST",
      token,
    ),
    undefined,
    env,
  );
  expect(res.status, "POST submissions must start").toBe(201);
  return res.json<SubmissionHeader>();
}

// Create one badge for the given user.
async function createBadge(token: string, title: string) {
  const form = new FormData();
  form.set("title", title);
  form.set("image", pngFile());
  const res = await app.request(
    new Request(`${BASE_URL}/api/v1/badges`, {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        Authorization: `Bearer ${token}`,
      },
      body: form,
    }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/badges must create").toBe(201);
  return res.json<Badge>();
}

// Insert one badge earning linked to a worksheet submission.
async function insertBadgeEarning(
  userId: string,
  badgeId: string,
  worksheetSubmissionId: string,
  earnedAt: number,
  id = crypto.randomUUID(),
) {
  await env.DB.prepare(
    "INSERT INTO badge_earning " +
      "(id, user_id, badge_id, worksheet_submission_id, earned_at) " +
      "VALUES (?, ?, ?, ?, ?)",
  )
    .bind(id, userId, badgeId, worksheetSubmissionId, earnedAt)
    .run();
  return id;
}

// Read the submission header of one learner and worksheet.
async function findHeader(worksheetId: string, userId: string) {
  return env.DB.prepare(
    "SELECT id, user_id as userId, status, " +
      "submitted_at as submittedAt, graded_at as gradedAt " +
      "FROM worksheet_submission WHERE worksheet_id = ? AND user_id = ?",
  )
    .bind(worksheetId, userId)
    .first<HeaderRow>();
}

// List every submission header of one worksheet.
async function listHeaders(worksheetId: string) {
  const result = await env.DB.prepare(
    "SELECT id, user_id as userId, status, " +
      "submitted_at as submittedAt, graded_at as gradedAt " +
      "FROM worksheet_submission WHERE worksheet_id = ? ORDER BY user_id",
  )
    .bind(worksheetId)
    .all<HeaderRow>();
  return result.results;
}

// Read one question submission row of one header.
async function findQuestionSubmission(
  submissionId: string,
  questionId: string,
) {
  return env.DB.prepare(
    "SELECT id, score_awarded as scoreAwarded, " +
      "is_correct as isCorrect FROM question_submission " +
      "WHERE worksheet_submission_id = ? AND question_id = ?",
  )
    .bind(submissionId, questionId)
    .first<QuestionSubmissionRow>();
}

// Collect every property name in a JSON value.
function collectKeys(value: unknown, keys = new Set<string>()) {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectKeys(item, keys);
    }
  } else if (value !== null && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      keys.add(key);
      collectKeys(item, keys);
    }
  }
  return keys;
}

type OpenApiSchema = {
  $ref?: string;
  type?: string | string[];
  properties?: Record<string, OpenApiSchema>;
  items?: OpenApiSchema;
  anyOf?: OpenApiSchema[];
  oneOf?: OpenApiSchema[];
  allOf?: OpenApiSchema[];
};

type OpenApiOperation = {
  tags?: string[];
  security?: Array<Record<string, string[]>>;
  requestBody?: {
    required?: boolean;
    content?: Record<string, { schema?: OpenApiSchema }>;
  };
  responses?: Record<
    string,
    { content?: Record<string, { schema?: OpenApiSchema }> }
  >;
};

type OpenApiDocument = {
  paths: Record<string, Record<string, OpenApiOperation>>;
  components: {
    schemas: Record<string, OpenApiSchema>;
    securitySchemes: Record<string, unknown>;
  };
};

// Resolve a local component schema reference.
function resolveSchema(doc: OpenApiDocument, schema?: OpenApiSchema) {
  if (!schema) {
    return undefined;
  }
  if (!schema.$ref) {
    return schema;
  }
  const name = schema.$ref.split("/").pop() ?? "";
  return doc.components.schemas[name];
}

// Find a resolved schema branch that holds the given property.
function schemaWithProperty(
  doc: OpenApiDocument,
  schema: OpenApiSchema | undefined,
  property: string,
): OpenApiSchema | undefined {
  const resolved = resolveSchema(doc, schema);
  if (!resolved) {
    return undefined;
  }
  if (resolved.properties && property in resolved.properties) {
    return resolved;
  }
  for (const branch of [
    ...(resolved.anyOf ?? []),
    ...(resolved.oneOf ?? []),
    ...(resolved.allOf ?? []),
  ]) {
    const found = schemaWithProperty(doc, branch, property);
    if (found) {
      return found;
    }
  }
  return undefined;
}

describe("learner answer", () => {
  test("rejects an unauthenticated answer request with 401", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Auth worksheet");
    const first = await createShortText(owner.token, worksheet.id, 1, "Paris", 1);
    const second = await createShortText(owner.token, worksheet.id, 2, "Rome", 1);

    const authed = await postAnswer(learner.token, worksheet.id, first.id, {
      answers: [{ slotId: slotId(first, 1), answerText: "Paris" }],
    });
    expect(authed.status, "POST answer route must exist").toBe(201);

    const res = await app.request(
      jsonRequest(answerPath(worksheet.id, second.id), "POST", {
        answers: [{ slotId: slotId(second, 1), answerText: "Rome" }],
      }),
      undefined,
      env,
    );
    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  test("answers 404 with JSON for a missing or soft-deleted worksheet", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Deleted worksheet");
    const question = await createShortText(
      owner.token,
      worksheet.id,
      1,
      "Paris",
      1,
    );
    const body = {
      answers: [{ slotId: slotId(question, 1), answerText: "Paris" }],
    };

    const missingRes = await postAnswer(
      learner.token,
      crypto.randomUUID(),
      question.id,
      body,
    );
    expect(missingRes.status).toBe(404);
    expect(missingRes.headers.get("content-type")).toContain(
      "application/json",
    );
    expect(await missingRes.json()).toEqual({ error: "Worksheet not found" });

    await deleteWorksheet(owner.token, worksheet.id);
    const deletedRes = await postAnswer(
      learner.token,
      worksheet.id,
      question.id,
      body,
    );
    expect(deletedRes.status).toBe(404);
    expect(deletedRes.headers.get("content-type")).toContain(
      "application/json",
    );
    expect(await deletedRes.json()).toEqual({ error: "Worksheet not found" });
  });

  test("answers 404 with JSON for a missing, soft-deleted, or foreign question", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Question worksheet");
    const active = await createShortText(owner.token, worksheet.id, 1, "Paris", 1);
    const deleted = await createShortText(
      owner.token,
      worksheet.id,
      2,
      "Rome",
      1,
    );
    const otherWorksheet = await createWorksheet(owner.token, "Other worksheet");
    const foreign = await createShortText(
      owner.token,
      otherWorksheet.id,
      1,
      "Berlin",
      1,
    );
    await deleteQuestion(owner.token, worksheet.id, deleted.id);

    const body = {
      answers: [{ slotId: slotId(active, 1), answerText: "Paris" }],
    };
    const questionIds = [crypto.randomUUID(), deleted.id, foreign.id];
    for (const questionId of questionIds) {
      const res = await postAnswer(
        learner.token,
        worksheet.id,
        questionId,
        body,
      );
      expect(res.status, questionId).toBe(404);
      expect(res.headers.get("content-type")).toContain(
        "application/json",
      );
      expect(await res.json(), questionId).toEqual({
        error: "Question not found",
      });
    }
  });

  test("rejects invalid answer bodies with 400", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Invalid body sheet");
    const single = await createSingleChoice(
      owner.token,
      worksheet.id,
      1,
      1,
      ["3", "4"],
      "4",
    );
    const otherSingle = await createSingleChoice(
      owner.token,
      worksheet.id,
      2,
      1,
      ["5", "6"],
      "5",
    );
    const text = await createShortText(owner.token, worksheet.id, 3, "Paris", 1);
    const otherText = await createShortText(
      owner.token,
      worksheet.id,
      4,
      "Rome",
      1,
    );
    const textSlot = slotId(text, 1);

    const cases: Array<[string, string, unknown]> = [
      [
        "wrong keys for a choice question",
        single.id,
        { answers: [{ slotId: textSlot, answerText: "Paris" }] },
      ],
      [
        "wrong keys for a text question",
        text.id,
        { optionIds: [optionId(single, "4")] },
      ],
      [
        "foreign option id",
        single.id,
        { optionIds: [optionId(otherSingle, "5")] },
      ],
      [
        "duplicate option id",
        single.id,
        { optionIds: [optionId(single, "4"), optionId(single, "4")] },
      ],
      ["empty option array", single.id, { optionIds: [] }],
      [
        "single_choice with two option ids",
        single.id,
        { optionIds: [optionId(single, "3"), optionId(single, "4")] },
      ],
      ["empty text array", text.id, { answers: [] }],
      [
        "foreign slot id",
        text.id,
        { answers: [{ slotId: slotId(otherText, 1), answerText: "Rome" }] },
      ],
      [
        "duplicate slot id",
        text.id,
        {
          answers: [
            { slotId: textSlot, answerText: "Paris" },
            { slotId: textSlot, answerText: "Lyon" },
          ],
        },
      ],
      [
        "empty answer text",
        text.id,
        { answers: [{ slotId: textSlot, answerText: "" }] },
      ],
      [
        "oversized answer text",
        text.id,
        { answers: [{ slotId: textSlot, answerText: "x".repeat(2001) }] },
      ],
    ];

    for (const [label, questionId, body] of cases) {
      const res = await postAnswer(
        learner.token,
        worksheet.id,
        questionId,
        body,
      );
      expect(res.status, label).toBe(400);
      expect(res.headers.get("content-type"), label).toContain(
        "application/json",
      );
      expect(await res.json(), label).toHaveProperty("error");
    }
  });

  test("stores the first answer and choice grades under a new header", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Choice worksheet");
    const single = await createSingleChoice(
      owner.token,
      worksheet.id,
      1,
      2,
      ["3", "4"],
      "4",
    );
    const multiple = await createMultipleChoice(owner.token, worksheet.id, 2, 3);
    await createShortText(owner.token, worksheet.id, 3, "Berlin", 4);

    const singleRes = await postAnswer(learner.token, worksheet.id, single.id, {
      optionIds: [optionId(single, "4")],
    });
    expect(singleRes.status).toBe(201);
    const singleBody = await singleRes.json<AnswerResponse>();
    expect(singleBody.question.id).toBe(single.id);
    expect(singleBody.question.answer).toEqual({
      selectedOptionIds: [optionId(single, "4")],
      answers: [],
      isCorrect: true,
      scoreAwarded: 2,
      correctOptionIds: [optionId(single, "4")],
      expectedAnswers: [],
    });

    const header = await findHeader(worksheet.id, learner.userId);
    expect(header).not.toBeNull();
    expect(header?.status).toBe("in_progress");
    expect(header?.submittedAt).toBeNull();
    expect(header?.gradedAt).toBeNull();

    const stored = await findQuestionSubmission(header!.id, single.id);
    expect(stored?.scoreAwarded).toBe(2);
    expect(stored?.isCorrect).toBe(1);
    const optionRows = await env.DB.prepare(
      "SELECT question_option_id as optionId FROM question_submission_option " +
        "WHERE question_submission_id = ?",
    )
      .bind(stored!.id)
      .all<{ optionId: string }>();
    expect(optionRows.results.map((row) => row.optionId)).toEqual([
      optionId(single, "4"),
    ]);

    const multipleRes = await postAnswer(
      learner.token,
      worksheet.id,
      multiple.id,
      {
        optionIds: [optionId(multiple, "2"), optionId(multiple, "5")],
      },
    );
    expect(multipleRes.status).toBe(201);
    const multipleBody = await multipleRes.json<AnswerResponse>();
    expect(multipleBody.question.answer.selectedOptionIds).toEqual([
      optionId(multiple, "2"),
      optionId(multiple, "5"),
    ]);
    expect(multipleBody.question.answer.isCorrect).toBe(true);
    expect(multipleBody.question.answer.scoreAwarded).toBe(3);

    const headers = await listHeaders(worksheet.id);
    expect(headers).toHaveLength(1);
  });

  test("stores per-slot text grades and leaves blank expected answers ungraded", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Text worksheet");
    const question = await createQuestion(owner.token, worksheet.id, {
      position: 1,
      questionType: "multi_text",
      promptText: "Name the river and the lake",
      promptImageUrl: null,
      points: 2,
      answerSlots: [
        { slotIndex: 1, slotLabel: "River", expectedAnswer: "Nile" },
        { slotIndex: 2, slotLabel: "Lake", expectedAnswer: "   " },
      ],
    });
    const firstSlot = slotId(question, 1);
    const secondSlot = slotId(question, 2);

    const res = await postAnswer(learner.token, worksheet.id, question.id, {
      answers: [
        { slotId: firstSlot, answerText: "  nile " },
        { slotId: secondSlot, answerText: "Any lake" },
      ],
    });
    expect(res.status).toBe(201);
    const body = await res.json<AnswerResponse>();
    expect(body.question.answer.isCorrect).toBeNull();
    expect(body.question.answer.scoreAwarded).toBeNull();

    const bySlot = new Map(
      body.question.answer.answers.map((row) => [row.slotId, row]),
    );
    expect(bySlot.get(firstSlot)).toEqual({
      slotId: firstSlot,
      answerText: "  nile ",
      isSlotCorrect: true,
    });
    expect(bySlot.get(secondSlot)).toEqual({
      slotId: secondSlot,
      answerText: "Any lake",
      isSlotCorrect: null,
    });
    expect(body.question.answer.expectedAnswers).toEqual([
      { slotId: firstSlot, expectedAnswer: "Nile" },
      { slotId: secondSlot, expectedAnswer: "   " },
    ]);

    const header = await findHeader(worksheet.id, learner.userId);
    const stored = await findQuestionSubmission(header!.id, question.id);
    expect(stored?.scoreAwarded).toBeNull();
    expect(stored?.isCorrect).toBeNull();

    const answerRows = await env.DB.prepare(
      "SELECT question_answer_slot_id as slotId, " +
        "answer_text as answerText, is_slot_correct as isSlotCorrect " +
        "FROM question_submission_answer WHERE question_submission_id = ?",
    )
      .bind(stored!.id)
      .all<{
        slotId: string;
        answerText: string;
        isSlotCorrect: number | null;
      }>();
    const storedBySlot = new Map(
      answerRows.results.map((row) => [row.slotId, row]),
    );
    expect(storedBySlot.get(firstSlot)?.isSlotCorrect).toBe(1);
    expect(storedBySlot.get(secondSlot)?.isSlotCorrect).toBeNull();
  });

  test("treats an omitted text slot as not correct", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Omitted slot sheet");
    const question = await createQuestion(owner.token, worksheet.id, {
      position: 1,
      questionType: "multi_text",
      promptText: "Name two rivers",
      promptImageUrl: null,
      points: 2,
      answerSlots: [
        { slotIndex: 1, slotLabel: "River 1", expectedAnswer: "Nile" },
        { slotIndex: 2, slotLabel: "River 2", expectedAnswer: "Amazon" },
      ],
    });
    const firstSlot = slotId(question, 1);

    const res = await postAnswer(learner.token, worksheet.id, question.id, {
      answers: [{ slotId: firstSlot, answerText: "Nile" }],
    });
    expect(res.status).toBe(201);
    const body = await res.json<AnswerResponse>();
    expect(body.question.answer.isCorrect).toBe(false);
    expect(body.question.answer.scoreAwarded).toBe(0);
    expect(body.question.answer.answers).toEqual([
      { slotId: firstSlot, answerText: "Nile", isSlotCorrect: true },
    ]);
    expect(body.question.answer.expectedAnswers).toHaveLength(2);
  });

  test("rejects a second answer with 409 and keeps the stored answer", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Locked worksheet");
    const question = await createSingleChoice(
      owner.token,
      worksheet.id,
      1,
      2,
      ["3", "4"],
      "4",
    );
    await createShortText(owner.token, worksheet.id, 2, "Paris", 1);

    const first = await postAnswer(learner.token, worksheet.id, question.id, {
      optionIds: [optionId(question, "3")],
    });
    expect(first.status).toBe(201);
    const firstBody = await first.json<AnswerResponse>();
    expect(firstBody.question.answer.isCorrect).toBe(false);
    expect(firstBody.question.answer.scoreAwarded).toBe(0);

    const second = await postAnswer(learner.token, worksheet.id, question.id, {
      optionIds: [optionId(question, "4")],
    });
    expect(second.status).toBe(409);
    expect(second.headers.get("content-type")).toContain("application/json");
    expect(await second.json()).toEqual({
      error: "Question already answered",
    });

    const header = await findHeader(worksheet.id, learner.userId);
    const stored = await findQuestionSubmission(header!.id, question.id);
    expect(stored?.scoreAwarded).toBe(0);
    expect(stored?.isCorrect).toBe(0);
    const optionRows = await env.DB.prepare(
      "SELECT question_option_id as optionId FROM question_submission_option " +
        "WHERE question_submission_id = ?",
    )
      .bind(stored!.id)
      .all<{ optionId: string }>();
    expect(optionRows.results.map((row) => row.optionId)).toEqual([
      optionId(question, "3"),
    ]);
  });

  test("maps a concurrent duplicate answer insert to 409", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Race worksheet");
    const question = await createShortText(owner.token, worksheet.id, 1, "Paris", 2);
    await createShortText(owner.token, worksheet.id, 2, "Rome", 2);
    const body = {
      answers: [{ slotId: slotId(question, 1), answerText: "Paris" }],
    };

    const [firstRes, secondRes] = await Promise.all([
      postAnswer(learner.token, worksheet.id, question.id, body),
      postAnswer(learner.token, worksheet.id, question.id, body),
    ]);
    const statuses = [firstRes.status, secondRes.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const conflict = firstRes.status === 409 ? firstRes : secondRes;
    expect(conflict.headers.get("content-type")).toContain("application/json");
    expect(await conflict.json()).toEqual({
      error: "Question already answered",
    });

    const header = await findHeader(worksheet.id, learner.userId);
    const rows = await env.DB.prepare(
      "SELECT id FROM question_submission " +
        "WHERE worksheet_submission_id = ? AND question_id = ?",
    )
      .bind(header!.id, question.id)
      .all<{ id: string }>();
    expect(rows.results).toHaveLength(1);

    const answerRows = await env.DB.prepare(
      "SELECT id FROM question_submission_answer " +
        "WHERE question_submission_id = ?",
    )
      .bind(rows.results[0]!.id)
      .all<{ id: string }>();
    expect(answerRows.results).toHaveLength(1);
  });

  test("completes the header when two questions are answered in parallel", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Parallel worksheet");
    const first = await createShortText(owner.token, worksheet.id, 1, "Paris", 1);
    const second = await createShortText(owner.token, worksheet.id, 2, "Rome", 1);

    const [firstRes, secondRes] = await Promise.all([
      postAnswer(learner.token, worksheet.id, first.id, {
        answers: [{ slotId: slotId(first, 1), answerText: "Paris" }],
      }),
      postAnswer(learner.token, worksheet.id, second.id, {
        answers: [{ slotId: slotId(second, 1), answerText: "Rome" }],
      }),
    ]);
    expect(firstRes.status).toBe(201);
    expect(secondRes.status).toBe(201);

    const header = await findHeader(worksheet.id, learner.userId);
    expect(header?.status).toBe("graded");
    expect(header?.submittedAt).not.toBeNull();
    expect(header?.gradedAt).not.toBeNull();

    const rows = await env.DB.prepare(
      "SELECT id FROM question_submission " +
        "WHERE worksheet_submission_id = ?",
    )
      .bind(header!.id)
      .all<{ id: string }>();
    expect(rows.results).toHaveLength(2);
  });

  test("completes the header when the owner deletes the last unanswered question", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Delete worksheet");
    const answered = await createShortText(
      owner.token,
      worksheet.id,
      1,
      "Paris",
      1,
    );
    const removed = await createShortText(
      owner.token,
      worksheet.id,
      2,
      "Rome",
      1,
    );

    const answerRes = await postAnswer(
      learner.token,
      worksheet.id,
      answered.id,
      {
        answers: [{ slotId: slotId(answered, 1), answerText: "Paris" }],
      },
    );
    expect(answerRes.status).toBe(201);
    const before = await findHeader(worksheet.id, learner.userId);
    expect(before?.status).toBe("in_progress");

    await deleteQuestion(owner.token, worksheet.id, removed.id);
    const after = await findHeader(worksheet.id, learner.userId);
    expect(after?.status).toBe("graded");
    expect(after?.submittedAt).not.toBeNull();
    expect(after?.gradedAt).not.toBeNull();
  });

  test("keeps the header in progress when a deleted question leaves an unanswered active question", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Delete partial sheet");
    const first = await createShortText(owner.token, worksheet.id, 1, "Paris", 1);
    const second = await createShortText(owner.token, worksheet.id, 2, "Rome", 1);
    const removed = await createShortText(owner.token, worksheet.id, 3, "Berlin", 1);

    const firstRes = await postAnswer(learner.token, worksheet.id, first.id, {
      answers: [{ slotId: slotId(first, 1), answerText: "Paris" }],
    });
    expect(firstRes.status).toBe(201);

    await deleteQuestion(owner.token, worksheet.id, removed.id);
    const middle = await findHeader(worksheet.id, learner.userId);
    expect(middle?.status).toBe("in_progress");

    const secondRes = await postAnswer(learner.token, worksheet.id, second.id, {
      answers: [{ slotId: slotId(second, 1), answerText: "Rome" }],
    });
    expect(secondRes.status).toBe(201);
    const after = await findHeader(worksheet.id, learner.userId);
    expect(after?.status).toBe("graded");
  });

  test("keeps two learners' submissions independent", async () => {
    const owner = await signUp();
    const learnerA = await signUp();
    const learnerB = await signUp();
    const worksheet = await createWorksheet(owner.token, "Shared worksheet");
    const choice = await createSingleChoice(
      owner.token,
      worksheet.id,
      1,
      2,
      ["3", "4"],
      "4",
    );
    const text = await createShortText(owner.token, worksheet.id, 2, "Paris", 3);

    const a1 = await postAnswer(learnerA.token, worksheet.id, choice.id, {
      optionIds: [optionId(choice, "4")],
    });
    expect(a1.status).toBe(201);
    expect((await a1.json<AnswerResponse>()).progress).toEqual({
      totalScore: 2,
      maxScore: 5,
      correctCount: 1,
      answeredCount: 1,
      questionCount: 2,
    });

    const b1 = await postAnswer(learnerB.token, worksheet.id, choice.id, {
      optionIds: [optionId(choice, "3")],
    });
    expect(b1.status).toBe(201);
    expect((await b1.json<AnswerResponse>()).progress).toEqual({
      totalScore: 0,
      maxScore: 5,
      correctCount: 0,
      answeredCount: 1,
      questionCount: 2,
    });

    const b2 = await postAnswer(learnerB.token, worksheet.id, text.id, {
      answers: [{ slotId: slotId(text, 1), answerText: "Paris" }],
    });
    expect(b2.status).toBe(201);
    expect((await b2.json<AnswerResponse>()).progress).toEqual({
      totalScore: 3,
      maxScore: 5,
      correctCount: 1,
      answeredCount: 2,
      questionCount: 2,
    });

    const headers = await listHeaders(worksheet.id);
    expect(headers).toHaveLength(2);
    const headerA = headers.find((row) => row.userId === learnerA.userId);
    const headerB = headers.find((row) => row.userId === learnerB.userId);
    expect(headerA).toBeDefined();
    expect(headerB).toBeDefined();
    expect(headerA?.id).not.toBe(headerB?.id);
    expect(headerA?.status).toBe("in_progress");
    expect(headerA?.submittedAt).toBeNull();
    expect(headerA?.gradedAt).toBeNull();
    expect(headerB?.status).toBe("graded");
    expect(headerB?.submittedAt).not.toBeNull();
    expect(headerB?.gradedAt).not.toBeNull();

    const aRow = await findQuestionSubmission(headerA!.id, choice.id);
    const bRow = await findQuestionSubmission(headerB!.id, choice.id);
    expect(aRow?.scoreAwarded).toBe(2);
    expect(bRow?.scoreAwarded).toBe(0);

    const aOptions = await env.DB.prepare(
      "SELECT question_option_id as optionId FROM question_submission_option " +
        "WHERE question_submission_id = ?",
    )
      .bind(aRow!.id)
      .all<{ optionId: string }>();
    const bOptions = await env.DB.prepare(
      "SELECT question_option_id as optionId FROM question_submission_option " +
        "WHERE question_submission_id = ?",
    )
      .bind(bRow!.id)
      .all<{ optionId: string }>();
    expect(aOptions.results.map((row) => row.optionId)).toEqual([
      optionId(choice, "4"),
    ]);
    expect(bOptions.results.map((row) => row.optionId)).toEqual([
      optionId(choice, "3"),
    ]);
  });

  test("computes the running tally after several answers", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Tally worksheet");
    const single = await createSingleChoice(
      owner.token,
      worksheet.id,
      1,
      2,
      ["3", "4"],
      "4",
    );
    const multiple = await createMultipleChoice(owner.token, worksheet.id, 2, 3);
    const text = await createShortText(owner.token, worksheet.id, 3, "Paris", 4);
    await createShortText(owner.token, worksheet.id, 4, "Berlin", 1);

    const first = await postAnswer(learner.token, worksheet.id, single.id, {
      optionIds: [optionId(single, "4")],
    });
    expect(first.status).toBe(201);
    expect((await first.json<AnswerResponse>()).progress).toEqual({
      totalScore: 2,
      maxScore: 10,
      correctCount: 1,
      answeredCount: 1,
      questionCount: 4,
    });

    const second = await postAnswer(learner.token, worksheet.id, multiple.id, {
      optionIds: [optionId(multiple, "2"), optionId(multiple, "4")],
    });
    expect(second.status).toBe(201);
    const secondBody = await second.json<AnswerResponse>();
    expect(secondBody.question.answer.scoreAwarded).toBe(0);
    expect(secondBody.question.answer.isCorrect).toBe(false);
    expect(secondBody.progress).toEqual({
      totalScore: 2,
      maxScore: 10,
      correctCount: 1,
      answeredCount: 2,
      questionCount: 4,
    });

    const third = await postAnswer(learner.token, worksheet.id, text.id, {
      answers: [{ slotId: slotId(text, 1), answerText: "  paris  " }],
    });
    expect(third.status).toBe(201);
    expect((await third.json<AnswerResponse>()).progress).toEqual({
      totalScore: 6,
      maxScore: 10,
      correctCount: 2,
      answeredCount: 3,
      questionCount: 4,
    });
  });

  test("keeps the header in progress until the last active answer", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Completion sheet");
    const first = await createShortText(owner.token, worksheet.id, 1, "A", 1);
    const second = await createShortText(owner.token, worksheet.id, 2, "B", 1);
    const deleted = await createShortText(owner.token, worksheet.id, 3, "C", 1);
    await deleteQuestion(owner.token, worksheet.id, deleted.id);

    const firstRes = await postAnswer(learner.token, worksheet.id, first.id, {
      answers: [{ slotId: slotId(first, 1), answerText: "A" }],
    });
    expect(firstRes.status).toBe(201);
    const afterFirst = await findHeader(worksheet.id, learner.userId);
    expect(afterFirst?.status).toBe("in_progress");
    expect(afterFirst?.submittedAt).toBeNull();
    expect(afterFirst?.gradedAt).toBeNull();

    const secondRes = await postAnswer(learner.token, worksheet.id, second.id, {
      answers: [{ slotId: slotId(second, 1), answerText: "B" }],
    });
    expect(secondRes.status).toBe(201);
    const afterSecond = await findHeader(worksheet.id, learner.userId);
    expect(afterSecond?.status).toBe("graded");
    expect(afterSecond?.submittedAt).not.toBeNull();
    expect(afterSecond?.gradedAt).not.toBeNull();
  });

  test("sets submitted with a null graded_at when a score stays null", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Manual sheet");
    const gradable = await createShortText(
      owner.token,
      worksheet.id,
      1,
      "Paris",
      1,
    );
    const manual = await createQuestion(owner.token, worksheet.id, {
      position: 2,
      questionType: "short_text",
      promptText: "Manual question",
      promptImageUrl: null,
      points: 2,
      answerSlots: [
        { slotIndex: 1, slotLabel: "Answer", expectedAnswer: null },
      ],
    });

    const firstRes = await postAnswer(
      learner.token,
      worksheet.id,
      gradable.id,
      {
        answers: [{ slotId: slotId(gradable, 1), answerText: "Paris" }],
      },
    );
    expect(firstRes.status).toBe(201);
    const afterFirst = await findHeader(worksheet.id, learner.userId);
    expect(afterFirst?.status).toBe("in_progress");

    const secondRes = await postAnswer(learner.token, worksheet.id, manual.id, {
      answers: [{ slotId: slotId(manual, 1), answerText: "Any answer" }],
    });
    expect(secondRes.status).toBe(201);
    const secondBody = await secondRes.json<AnswerResponse>();
    expect(secondBody.question.answer.scoreAwarded).toBeNull();
    expect(secondBody.question.answer.isCorrect).toBeNull();

    const afterSecond = await findHeader(worksheet.id, learner.userId);
    expect(afterSecond?.status).toBe("submitted");
    expect(afterSecond?.submittedAt).not.toBeNull();
    expect(afterSecond?.gradedAt).toBeNull();
  });

  test("reopens a finished submission when a question is added", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Extended sheet");
    const first = await createShortText(owner.token, worksheet.id, 1, "A", 1);

    const firstRes = await postAnswer(learner.token, worksheet.id, first.id, {
      answers: [{ slotId: slotId(first, 1), answerText: "A" }],
    });
    expect(firstRes.status).toBe(201);
    const closed = await findHeader(worksheet.id, learner.userId);
    expect(closed?.status).toBe("graded");
    expect(closed?.submittedAt).not.toBeNull();
    expect(closed?.gradedAt).not.toBeNull();

    const added = await createShortText(owner.token, worksheet.id, 2, "B", 1);
    const reopened = await findHeader(worksheet.id, learner.userId);
    expect(reopened?.status).toBe("in_progress");
    expect(reopened?.submittedAt).toBeNull();
    expect(reopened?.gradedAt).toBeNull();

    const addedRes = await postAnswer(learner.token, worksheet.id, added.id, {
      answers: [{ slotId: slotId(added, 1), answerText: "B" }],
    });
    expect(addedRes.status).toBe(201);
    const finished = await findHeader(worksheet.id, learner.userId);
    expect(finished?.status).toBe("graded");
    expect(finished?.submittedAt).not.toBeNull();
    expect(finished?.gradedAt).not.toBeNull();
  });

  test("answers 409 when the submission is not in progress", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Closed worksheet");
    const first = await createShortText(owner.token, worksheet.id, 1, "Paris", 1);
    const second = await createShortText(owner.token, worksheet.id, 2, "Rome", 1);
    const submission = await startSubmission(learner.token, worksheet.id);

    const statuses = ["submitted", "graded"];
    const questions = [first, second];
    for (let index = 0; index < statuses.length; index += 1) {
      await env.DB.prepare(
        "UPDATE worksheet_submission SET status = ? WHERE id = ?",
      )
        .bind(statuses[index], submission.id)
        .run();
      const question = questions[index]!;
      const res = await postAnswer(learner.token, worksheet.id, question.id, {
        answers: [{ slotId: slotId(question, 1), answerText: "Paris" }],
      });
      expect(res.status, statuses[index]).toBe(409);
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(await res.json(), statuses[index]).toEqual({
        error: "Submission is not in_progress",
      });
    }

    const rows = await env.DB.prepare(
      "SELECT id FROM question_submission WHERE worksheet_submission_id = ?",
    )
      .bind(submission.id)
      .all<{ id: string }>();
    expect(rows.results).toHaveLength(0);
  });

  test("returns the correct answer, updated tally, and earned badges", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Response worksheet");
    const choice = await createSingleChoice(
      owner.token,
      worksheet.id,
      1,
      2,
      ["3", "4"],
      "4",
    );
    const text = await createShortText(owner.token, worksheet.id, 2, "Paris", 3);
    await createShortText(owner.token, worksheet.id, 3, "Berlin", 4);
    const submission = await startSubmission(learner.token, worksheet.id);
    const badge = await createBadge(owner.token, "Quiz badge");
    const earnedAt = 1_700_000_100;
    const earningId = await insertBadgeEarning(
      learner.userId,
      badge.id,
      submission.id,
      earnedAt,
    );
    const expectedBadges = [
      {
        id: earningId,
        badgeId: badge.id,
        title: "Quiz badge",
        url: badge.url,
        earnedAt: iso(earnedAt),
      },
    ];

    const wrongRes = await postAnswer(learner.token, worksheet.id, choice.id, {
      optionIds: [optionId(choice, "3")],
    });
    expect(wrongRes.status).toBe(201);
    const wrongBody = await wrongRes.json<AnswerResponse>();
    expect(wrongBody.question).toEqual({
      id: choice.id,
      position: 1,
      questionType: "single_choice",
      promptText: "Prompt 1",
      promptImageUrl: null,
      points: 2,
      options: [
        { id: optionId(choice, "3"), label: "3", position: 1 },
        { id: optionId(choice, "4"), label: "4", position: 2 },
      ],
      answerSlots: [],
      answer: {
        selectedOptionIds: [optionId(choice, "3")],
        answers: [],
        isCorrect: false,
        scoreAwarded: 0,
        correctOptionIds: [optionId(choice, "4")],
        expectedAnswers: [],
      },
    });
    expect(wrongBody.progress).toEqual({
      totalScore: 0,
      maxScore: 9,
      correctCount: 0,
      answeredCount: 1,
      questionCount: 3,
    });
    expect(wrongBody.earnedBadges).toEqual(expectedBadges);

    const correctRes = await postAnswer(learner.token, worksheet.id, text.id, {
      answers: [{ slotId: slotId(text, 1), answerText: " Paris " }],
    });
    expect(correctRes.status).toBe(201);
    const correctBody = await correctRes.json<AnswerResponse>();
    expect(correctBody.question.answer).toEqual({
      selectedOptionIds: [],
      answers: [
        {
          slotId: slotId(text, 1),
          answerText: " Paris ",
          isSlotCorrect: true,
        },
      ],
      isCorrect: true,
      scoreAwarded: 3,
      correctOptionIds: [],
      expectedAnswers: [
        { slotId: slotId(text, 1), expectedAnswer: "Paris" },
      ],
    });
    expect(correctBody.progress).toEqual({
      totalScore: 3,
      maxScore: 9,
      correctCount: 1,
      answeredCount: 2,
      questionCount: 3,
    });
    expect(correctBody.earnedBadges).toEqual(expectedBadges);

    const earningRows = await env.DB.prepare(
      "SELECT id FROM badge_earning WHERE user_id = ?",
    )
      .bind(learner.userId)
      .all<{ id: string }>();
    expect(earningRows.results).toHaveLength(1);

    const forbidden = [
      "deletedAt",
      "createdAt",
      "updatedAt",
      "userId",
      "questionId",
      "worksheetSubmissionId",
      "questionSubmissionId",
      "questionOptionId",
      "questionAnswerSlotId",
    ];
    expect(
      [...collectKeys(wrongBody)].filter((key) => forbidden.includes(key)),
    ).toEqual([]);
  });

  test("documents the answer path and schemas in OpenAPI", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);
    const spec = await res.json<OpenApiDocument>();
    const path =
      spec.paths[
        "/api/v1/worksheets/{worksheetId}/questions/{questionId}/answer"
      ];

    expect(path).toBeDefined();
    expect(Object.keys(path ?? {})).toEqual(["post"]);
    const operation = path?.post;
    expect(operation?.tags).toEqual(["submissions"]);
    expect(operation?.security).toEqual(
      expect.arrayContaining([{ bearerAuth: [] }, { cookieAuth: [] }]),
    );
    expect(spec.components.securitySchemes).toEqual(
      expect.objectContaining({
        bearerAuth: expect.anything(),
        cookieAuth: expect.anything(),
      }),
    );
    for (const status of ["201", "400", "401", "404", "409"]) {
      expect(operation?.responses?.[status], status).toBeDefined();
    }

    const bodySchema =
      operation?.requestBody?.content?.["application/json"]?.schema;
    expect(bodySchema, "the answer request body schema must exist").toBeDefined();
    expect(schemaWithProperty(spec, bodySchema, "optionIds")).toBeDefined();
    expect(schemaWithProperty(spec, bodySchema, "answers")).toBeDefined();

    const responseSchemaRef =
      operation?.responses?.["201"]?.content?.["application/json"]?.schema;
    const responseSchema = schemaWithProperty(
      spec,
      responseSchemaRef,
      "earnedBadges",
    );
    expect(responseSchema, "the answer response schema must exist").toBeDefined();
    for (const key of ["question", "progress", "earnedBadges"]) {
      expect(responseSchema?.properties ?? {}).toHaveProperty(key);
    }

    const questionSchema = schemaWithProperty(
      spec,
      responseSchema?.properties?.question,
      "answerSlots",
    );
    expect(questionSchema, "the question schema must exist").toBeDefined();
    for (const key of [
      "id",
      "position",
      "questionType",
      "promptText",
      "promptImageUrl",
      "points",
      "options",
      "answerSlots",
      "answer",
    ]) {
      expect(questionSchema?.properties ?? {}).toHaveProperty(key);
    }

    const answerSchema = schemaWithProperty(
      spec,
      questionSchema?.properties?.answer,
      "correctOptionIds",
    );
    expect(answerSchema, "the answer schema must exist").toBeDefined();
    for (const key of [
      "selectedOptionIds",
      "answers",
      "isCorrect",
      "scoreAwarded",
      "correctOptionIds",
      "expectedAnswers",
    ]) {
      expect(answerSchema?.properties ?? {}).toHaveProperty(key);
    }

    const progressSchema = schemaWithProperty(
      spec,
      responseSchema?.properties?.progress,
      "answeredCount",
    );
    expect(progressSchema, "the progress schema must exist").toBeDefined();
    for (const key of [
      "totalScore",
      "maxScore",
      "correctCount",
      "answeredCount",
      "questionCount",
    ]) {
      expect(progressSchema?.properties ?? {}).toHaveProperty(key);
    }

    const badgeSchema = schemaWithProperty(
      spec,
      responseSchema?.properties?.earnedBadges?.items,
      "badgeId",
    );
    expect(badgeSchema, "the earned badge schema must exist").toBeDefined();
    for (const key of ["id", "badgeId", "title", "url", "earnedAt"]) {
      expect(badgeSchema?.properties ?? {}).toHaveProperty(key);
    }
  });

  test("removes the old save and final submit routes", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Old routes sheet");
    const question = await createShortText(
      owner.token,
      worksheet.id,
      1,
      "Paris",
      1,
    );
    const submission = await startSubmission(learner.token, worksheet.id);

    const saveRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/submissions/${submission.id}/questions/${question.id}`,
        "POST",
        learner.token,
        {
          answers: [{ slotId: slotId(question, 1), answerText: "Paris" }],
        },
      ),
      undefined,
      env,
    );
    expect(saveRes.status, "the old save route must be removed").toBe(404);

    const submitRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/submissions/${submission.id}/submit`,
        "POST",
        learner.token,
        { questions: [] },
      ),
      undefined,
      env,
    );
    expect(submitRes.status, "the old submit route must be removed").toBe(404);

    const specRes = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(specRes.status).toBe(200);
    const spec = await specRes.json<{ paths: Record<string, unknown> }>();
    expect(spec.paths).not.toHaveProperty(
      "/api/v1/worksheets/{worksheetId}/submissions/{id}/questions/{questionId}",
    );
    expect(spec.paths).not.toHaveProperty(
      "/api/v1/worksheets/{worksheetId}/submissions/{id}/submit",
    );
  });
});
