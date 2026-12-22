import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

/**
 * Tests for the learner progress endpoint of issue #187.
 * The endpoint returns the learner worksheet view in one request.
 */

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

type QuestionOption = {
  id: string;
  label: string;
  position: number;
  isCorrect?: boolean;
};

type AnswerSlot = {
  id: string;
  slotIndex: number;
  slotLabel: string | null;
  expectedAnswer?: string | null;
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

type ProgressAnswerRow = {
  slotId: string;
  answerText: string;
  isSlotCorrect: boolean | null;
};

type ProgressAnswer = {
  selectedOptionIds: string[];
  answers: ProgressAnswerRow[];
  isCorrect: boolean | null;
  scoreAwarded: number | null;
  correctOptionIds: string[];
  expectedAnswers: Array<{
    slotId: string;
    expectedAnswer: string | null;
  }>;
};

type ProgressQuestion = {
  id: string;
  position: number;
  questionType: string;
  promptText: string | null;
  promptImageUrl: string | null;
  points: number;
  options: Array<{
    id: string;
    label: string;
    position: number;
  }>;
  answerSlots: Array<{
    id: string;
    slotIndex: number;
    slotLabel: string | null;
  }>;
  answer: ProgressAnswer | null;
};

type EarnedBadge = {
  id: string;
  badgeId: string;
  title: string;
  url: string;
  earnedAt: string;
};

type Progress = {
  worksheetId: string;
  title: string;
  status: string | null;
  totalScore: number;
  maxScore: number;
  correctCount: number;
  answeredCount: number;
  questionCount: number;
  earnedBadges: EarnedBadge[];
  questions: ProgressQuestion[];
};

type Badge = {
  id: string;
  title: string;
  url: string;
  userId: string;
};

// Small 1x1 PNG file for multipart badge create requests.
const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function pngFile() {
  const bytes = Uint8Array.from(atob(PNG_BASE64), (char) => char.charCodeAt(0));
  return new File([bytes], "badge.png", { type: "image/png" });
}

// Convert a unix timestamp in seconds to an ISO date string.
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

// Start one submission as the learner.
async function startSubmission(token: string, worksheetId: string) {
  const res = await app.request(
    authRequest(`/api/v1/worksheets/${worksheetId}/submissions`, "POST", token),
    undefined,
    env,
  );
  expect(res.status, "POST submissions must start").toBe(201);
  return res.json<SubmissionHeader>();
}

// Answer one question through the one-time graded answer route.
async function answerQuestion(
  token: string,
  worksheetId: string,
  questionId: string,
  body: unknown,
) {
  const res = await app.request(
    authRequest(
      `/api/v1/worksheets/${worksheetId}/questions/${questionId}/answer`,
      "POST",
      token,
      body,
    ),
    undefined,
    env,
  );
  expect(res.status, "POST answer must grade the answer").toBe(201);
  return res;
}

// Save one answer through the one-time graded answer route.
async function saveAnswer(
  token: string,
  worksheetId: string,
  _submissionId: string,
  questionId: string,
  body: unknown,
) {
  return answerQuestion(token, worksheetId, questionId, body);
}

// Answer every question entry of one submission.
async function submitWorksheet(
  token: string,
  worksheetId: string,
  _submissionId: string,
  questions: unknown[],
) {
  let res: Response | undefined;
  for (const entry of questions as Array<{ questionId: string }>) {
    const { questionId, ...body } = entry;
    res = await answerQuestion(token, worksheetId, questionId, body);
  }
  return res;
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

// Soft delete one badge as its owner.
async function deleteBadge(token: string, badgeId: string) {
  const res = await app.request(
    authRequest(`/api/v1/badges/${badgeId}`, "DELETE", token),
    undefined,
    env,
  );
  expect(res.status, "DELETE /api/v1/badges/{id} must delete").toBe(204);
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

// Path of the learner progress endpoint of one worksheet.
const progressPath = (worksheetId: string) =>
  `/api/v1/worksheets/${worksheetId}/progress`;

// Send an authenticated progress request.
async function getProgress(token: string, worksheetId: string) {
  return app.request(
    authRequest(progressPath(worksheetId), "GET", token),
    undefined,
    env,
  );
}

// Find one question in a progress response by id.
function findQuestion(body: Progress, questionId: string) {
  const question = body.questions.find((row) => row.id === questionId);
  if (!question) {
    throw new Error(`The progress response has no question ${questionId}`);
  }
  return question;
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

type OpenApiDocument = {
  paths: Record<
    string,
    Record<
      string,
      {
        tags?: string[];
        security?: Array<Record<string, string[]>>;
        responses?: Record<
          string,
          { content?: Record<string, { schema?: OpenApiSchema }> }
        >;
      }
    >
  >;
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

describe("learner progress", () => {
  test("rejects an unauthenticated progress request with 401", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Progress worksheet");

    const authed = await getProgress(user.token, worksheet.id);
    expect(authed.status, "GET progress must exist").toBe(200);

    const res = await app.request(
      jsonRequest(progressPath(worksheet.id), "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  test("answers 404 with JSON for a missing or soft-deleted worksheet", async () => {
    const user = await signUp();

    const missingRes = await getProgress(user.token, crypto.randomUUID());
    expect(missingRes.status).toBe(404);
    expect(missingRes.headers.get("content-type")).toContain(
      "application/json",
    );
    expect(await missingRes.json()).toEqual({ error: "Worksheet not found" });

    const worksheet = await createWorksheet(user.token, "Deleted worksheet");
    await deleteWorksheet(user.token, worksheet.id);

    const deletedRes = await getProgress(user.token, worksheet.id);
    expect(deletedRes.status).toBe(404);
    expect(deletedRes.headers.get("content-type")).toContain(
      "application/json",
    );
    expect(await deletedRes.json()).toEqual({ error: "Worksheet not found" });
  });

  test("returns unanswered questions in position order with zero tally", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Algebra 1");

    const text = await createQuestion(owner.token, worksheet.id, {
      position: 2,
      questionType: "short_text",
      promptText: "What is the capital of France?",
      promptImageUrl: null,
      points: 4,
      answerSlots: [
        { slotIndex: 1, slotLabel: "Answer", expectedAnswer: "Paris" },
      ],
    });
    const choice = await createQuestion(owner.token, worksheet.id, {
      position: 1,
      questionType: "single_choice",
      promptText: "What is 2 + 2?",
      promptImageUrl: "https://example.com/question.png",
      points: 1,
      options: [
        { label: "4", position: 2, isCorrect: true },
        { label: "3", position: 1, isCorrect: false },
      ],
    });
    await startSubmission(learner.token, worksheet.id);

    const res = await getProgress(learner.token, worksheet.id);
    expect(res.status).toBe(200);
    const body = await res.json<Progress>();

    expect(body).toEqual({
      worksheetId: worksheet.id,
      title: "Algebra 1",
      status: "in_progress",
      totalScore: 0,
      maxScore: 5,
      correctCount: 0,
      answeredCount: 0,
      questionCount: 2,
      earnedBadges: [],
      questions: [
        {
          id: choice.id,
          position: 1,
          questionType: "single_choice",
          promptText: "What is 2 + 2?",
          promptImageUrl: "https://example.com/question.png",
          points: 1,
          options: [
            { id: optionId(choice, "3"), label: "3", position: 1 },
            { id: optionId(choice, "4"), label: "4", position: 2 },
          ],
          answerSlots: [],
          answer: null,
        },
        {
          id: text.id,
          position: 2,
          questionType: "short_text",
          promptText: "What is the capital of France?",
          promptImageUrl: null,
          points: 4,
          options: [],
          answerSlots: [
            {
              id: slotId(text, 1),
              slotIndex: 1,
              slotLabel: "Answer",
              answerFormat: "text",
              fieldSize: "medium",
            },
          ],
          answer: null,
        },
      ],
    });
  });

  test("returns a null status before a submission starts", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Draft worksheet");
    await createShortText(owner.token, worksheet.id, 1, "Paris", 1);

    const res = await getProgress(learner.token, worksheet.id);
    expect(res.status).toBe(200);
    const body = await res.json<Progress>();

    expect(body.status).toBeNull();
    expect(body.answeredCount).toBe(0);
  });

  test("reopens the submission when a question is added after completion", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Finished worksheet");
    const first = await createShortText(
      owner.token,
      worksheet.id,
      1,
      "Paris",
      1,
    );
    const submission = await startSubmission(learner.token, worksheet.id);
    await submitWorksheet(learner.token, worksheet.id, submission.id, [
      {
        questionId: first.id,
        answers: [{ slotId: slotId(first, 1), answerText: "Paris" }],
      },
    ]);
    const added = await createShortText(
      owner.token,
      worksheet.id,
      2,
      "Rome",
      1,
    );

    const res = await getProgress(learner.token, worksheet.id);
    expect(res.status).toBe(200);
    const body = await res.json<Progress>();

    expect(body.status).toBe("in_progress");
    expect(body.answeredCount).toBe(1);
    expect(body.questionCount).toBe(2);
    expect(findQuestion(body, added.id).answer).toBeNull();
  });

  test("returns answers and grades for answered questions only", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Answered worksheet");
    const choice = await createSingleChoice(
      owner.token,
      worksheet.id,
      1,
      1,
      ["3", "4"],
      "4",
    );
    const text = await createShortText(
      owner.token,
      worksheet.id,
      2,
      "Paris",
      4,
    );
    const unanswered = await createShortText(
      owner.token,
      worksheet.id,
      3,
      "Berlin",
      2,
    );
    const submission = await startSubmission(learner.token, worksheet.id);
    await submitWorksheet(learner.token, worksheet.id, submission.id, [
      { questionId: choice.id, optionIds: [optionId(choice, "4")] },
      {
        questionId: text.id,
        answers: [{ slotId: slotId(text, 1), answerText: "Paris" }],
      },
    ]);

    const res = await getProgress(learner.token, worksheet.id);
    expect(res.status).toBe(200);
    const body = await res.json<Progress>();

    expect(body.totalScore).toBe(5);
    expect(body.maxScore).toBe(7);
    expect(body.correctCount).toBe(2);
    expect(body.answeredCount).toBe(2);
    expect(body.questionCount).toBe(3);
    expect(findQuestion(body, choice.id).answer).toEqual({
      selectedOptionIds: [optionId(choice, "4")],
      answers: [],
      isCorrect: true,
      scoreAwarded: 1,
      correctOptionIds: [optionId(choice, "4")],
      expectedAnswers: [],
    });
    expect(findQuestion(body, text.id).answer).toEqual({
      selectedOptionIds: [],
      answers: [
        {
          slotId: slotId(text, 1),
          answerText: "Paris",
          isSlotCorrect: true,
        },
      ],
      isCorrect: true,
      scoreAwarded: 4,
      correctOptionIds: [],
      expectedAnswers: [{ slotId: slotId(text, 1), expectedAnswer: "Paris" }],
    });
    expect(findQuestion(body, unanswered.id).answer).toBeNull();
  });

  test("hides correct answers on unanswered questions", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Unanswered sheet");
    const choice = await createSingleChoice(
      owner.token,
      worksheet.id,
      1,
      1,
      ["3", "4"],
      "4",
    );
    const text = await createShortText(
      owner.token,
      worksheet.id,
      2,
      "TOP-SECRET-ANSWER",
      2,
    );
    await startSubmission(learner.token, worksheet.id);

    const res = await getProgress(learner.token, worksheet.id);
    expect(res.status).toBe(200);
    const body = await res.json<Progress>();
    const choiceView = findQuestion(body, choice.id);
    const textView = findQuestion(body, text.id);

    expect(choiceView.answer).toBeNull();
    for (const option of choiceView.options) {
      expect(option).not.toHaveProperty("isCorrect");
    }
    expect(choiceView).not.toHaveProperty("correctOptionIds");

    expect(textView.answer).toBeNull();
    for (const slot of textView.answerSlots) {
      expect(slot).not.toHaveProperty("expectedAnswer");
    }
    expect(textView).not.toHaveProperty("expectedAnswers");
    expect(JSON.stringify(body)).not.toContain("TOP-SECRET-ANSWER");
  });

  test("returns a wrong answer with its correct choice answer", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Wrong worksheet");
    const question = await createSingleChoice(
      owner.token,
      worksheet.id,
      1,
      2,
      ["3", "4", "5"],
      "4",
    );
    const submission = await startSubmission(learner.token, worksheet.id);
    await submitWorksheet(learner.token, worksheet.id, submission.id, [
      { questionId: question.id, optionIds: [optionId(question, "3")] },
    ]);

    const res = await getProgress(learner.token, worksheet.id);
    expect(res.status).toBe(200);
    const body = await res.json<Progress>();

    expect(findQuestion(body, question.id).answer).toEqual({
      selectedOptionIds: [optionId(question, "3")],
      answers: [],
      isCorrect: false,
      scoreAwarded: 0,
      correctOptionIds: [optionId(question, "4")],
      expectedAnswers: [],
    });
  });

  test("returns per-slot text grades and expected answers", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Text worksheet");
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
    const secondSlot = slotId(question, 2);
    const submission = await startSubmission(learner.token, worksheet.id);
    await submitWorksheet(learner.token, worksheet.id, submission.id, [
      {
        questionId: question.id,
        answers: [
          { slotId: firstSlot, answerText: "Nile" },
          { slotId: secondSlot, answerText: "Wrong river" },
        ],
      },
    ]);

    const res = await getProgress(learner.token, worksheet.id);
    expect(res.status).toBe(200);
    const body = await res.json<Progress>();
    const answer = findQuestion(body, question.id).answer;

    expect(answer?.isCorrect).toBe(false);
    expect(answer?.scoreAwarded).toBe(0);
    expect(answer?.selectedOptionIds).toEqual([]);
    expect(answer?.correctOptionIds).toEqual([]);
    expect(answer?.answers).toHaveLength(2);
    expect(answer?.expectedAnswers).toHaveLength(2);

    const answersBySlot = new Map(
      (answer?.answers ?? []).map((row) => [row.slotId, row]),
    );
    expect(answersBySlot.get(firstSlot)).toEqual({
      slotId: firstSlot,
      answerText: "Nile",
      isSlotCorrect: true,
    });
    expect(answersBySlot.get(secondSlot)).toEqual({
      slotId: secondSlot,
      answerText: "Wrong river",
      isSlotCorrect: false,
    });

    const expectedBySlot = new Map(
      (answer?.expectedAnswers ?? []).map((row) => [row.slotId, row]),
    );
    expect(expectedBySlot.get(firstSlot)).toEqual({
      slotId: firstSlot,
      expectedAnswer: "Nile",
    });
    expect(expectedBySlot.get(secondSlot)).toEqual({
      slotId: secondSlot,
      expectedAnswer: "Amazon",
    });
  });

  test("computes the running tally from scores and answered questions", async () => {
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
    const multiple = await createQuestion(owner.token, worksheet.id, {
      position: 2,
      questionType: "multiple_choice",
      promptText: "Pick the prime numbers",
      promptImageUrl: null,
      points: 3,
      options: [
        { label: "2", position: 1, isCorrect: true },
        { label: "4", position: 2, isCorrect: false },
        { label: "5", position: 3, isCorrect: true },
      ],
    });
    const text = await createShortText(
      owner.token,
      worksheet.id,
      3,
      "Paris",
      4,
    );
    const skipped = await createShortText(
      owner.token,
      worksheet.id,
      4,
      "Berlin",
      1,
    );
    const submission = await startSubmission(learner.token, worksheet.id);
    await submitWorksheet(learner.token, worksheet.id, submission.id, [
      { questionId: single.id, optionIds: [optionId(single, "4")] },
      {
        questionId: multiple.id,
        optionIds: [optionId(multiple, "2"), optionId(multiple, "4")],
      },
      {
        questionId: text.id,
        answers: [{ slotId: slotId(text, 1), answerText: "Paris" }],
      },
    ]);

    const res = await getProgress(learner.token, worksheet.id);
    expect(res.status).toBe(200);
    const body = await res.json<Progress>();

    expect(body.totalScore).toBe(6);
    expect(body.maxScore).toBe(10);
    expect(body.correctCount).toBe(2);
    expect(body.answeredCount).toBe(3);
    expect(body.questionCount).toBe(4);
    expect(findQuestion(body, single.id).answer?.scoreAwarded).toBe(2);
    expect(findQuestion(body, multiple.id).answer?.scoreAwarded).toBe(0);
    expect(findQuestion(body, multiple.id).answer?.isCorrect).toBe(false);
    expect(findQuestion(body, text.id).answer?.scoreAwarded).toBe(4);
    expect(findQuestion(body, skipped.id).answer).toBeNull();
  });

  test("shows only the learner's own answers and badges", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const other = await signUp();
    const worksheet = await createWorksheet(owner.token, "Shared worksheet");
    const first = await createShortText(
      owner.token,
      worksheet.id,
      1,
      "Paris",
      2,
    );
    const second = await createShortText(
      owner.token,
      worksheet.id,
      2,
      "Rome",
      3,
    );
    const submission = await startSubmission(learner.token, worksheet.id);
    const otherSubmission = await startSubmission(other.token, worksheet.id);
    await submitWorksheet(learner.token, worksheet.id, submission.id, [
      {
        questionId: first.id,
        answers: [{ slotId: slotId(first, 1), answerText: "Paris" }],
      },
    ]);
    await submitWorksheet(other.token, worksheet.id, otherSubmission.id, [
      {
        questionId: first.id,
        answers: [{ slotId: slotId(first, 1), answerText: "London" }],
      },
      {
        questionId: second.id,
        answers: [{ slotId: slotId(second, 1), answerText: "Rome" }],
      },
    ]);

    const badge = await createBadge(learner.token, "Learner badge");
    const otherBadge = await createBadge(other.token, "Other badge");
    const earnedAt = 1_700_000_100;
    const earningId = await insertBadgeEarning(
      learner.userId,
      badge.id,
      submission.id,
      earnedAt,
    );
    await insertBadgeEarning(
      other.userId,
      otherBadge.id,
      otherSubmission.id,
      earnedAt,
    );

    const res = await getProgress(learner.token, worksheet.id);
    expect(res.status).toBe(200);
    const body = await res.json<Progress>();

    expect(findQuestion(body, first.id).answer?.answers[0]?.answerText).toBe(
      "Paris",
    );
    expect(findQuestion(body, second.id).answer).toBeNull();
    expect(body.answeredCount).toBe(1);
    expect(body.earnedBadges).toEqual([
      {
        id: earningId,
        badgeId: badge.id,
        title: "Learner badge",
        url: badge.url,
        earnedAt: iso(earnedAt),
      },
    ]);
  });

  test("keeps soft-deleted answered questions and drops unanswered ones", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Deleted questions");
    const active = await createShortText(
      owner.token,
      worksheet.id,
      1,
      "Active",
      1,
    );
    const answered = await createShortText(
      owner.token,
      worksheet.id,
      2,
      "Answered",
      2,
    );
    const untouched = await createShortText(
      owner.token,
      worksheet.id,
      3,
      "Untouched",
      3,
    );
    const submission = await startSubmission(learner.token, worksheet.id);
    await saveAnswer(learner.token, worksheet.id, submission.id, answered.id, {
      answers: [{ slotId: slotId(answered, 1), answerText: "Answered" }],
    });
    await deleteQuestion(owner.token, worksheet.id, answered.id);
    await deleteQuestion(owner.token, worksheet.id, untouched.id);

    const res = await getProgress(learner.token, worksheet.id);
    expect(res.status).toBe(200);
    const body = await res.json<Progress>();

    expect(body.questions.map((question) => question.id)).toEqual([
      active.id,
      answered.id,
    ]);
    expect(body.questionCount).toBe(2);
    expect(body.maxScore).toBe(3);
    expect(findQuestion(body, active.id).answer).toBeNull();
    expect(findQuestion(body, answered.id).answer?.answers).toEqual([
      {
        slotId: slotId(answered, 1),
        answerText: "Answered",
        isSlotCorrect: true,
      },
    ]);
  });

  test("includes a soft-deleted badge earned for the submission", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Badge worksheet");
    const submission = await startSubmission(learner.token, worksheet.id);
    const badge = await createBadge(owner.token, "Old badge");
    const earnedAt = 1_700_000_100;
    const earningId = await insertBadgeEarning(
      learner.userId,
      badge.id,
      submission.id,
      earnedAt,
    );
    await deleteBadge(owner.token, badge.id);

    const res = await getProgress(learner.token, worksheet.id);
    expect(res.status).toBe(200);
    const body = await res.json<Progress>();

    expect(body.earnedBadges).toEqual([
      {
        id: earningId,
        badgeId: badge.id,
        title: "Old badge",
        url: badge.url,
        earnedAt: iso(earnedAt),
      },
    ]);
  });

  test("omits deletedAt and other internal fields from the response", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Clean worksheet");
    const choice = await createSingleChoice(
      owner.token,
      worksheet.id,
      1,
      1,
      ["3", "4"],
      "4",
    );
    const text = await createShortText(
      owner.token,
      worksheet.id,
      2,
      "Paris",
      2,
    );
    const submission = await startSubmission(learner.token, worksheet.id);
    await submitWorksheet(learner.token, worksheet.id, submission.id, [
      { questionId: choice.id, optionIds: [optionId(choice, "4")] },
      {
        questionId: text.id,
        answers: [{ slotId: slotId(text, 1), answerText: "Paris" }],
      },
    ]);
    const badge = await createBadge(owner.token, "Progress badge");
    await insertBadgeEarning(
      learner.userId,
      badge.id,
      submission.id,
      1_700_000_100,
    );

    const res = await getProgress(learner.token, worksheet.id);
    expect(res.status).toBe(200);
    const body = await res.json<Progress>();

    expect(Object.keys(body).sort()).toEqual(
      [
        "worksheetId",
        "title",
        "status",
        "totalScore",
        "maxScore",
        "correctCount",
        "answeredCount",
        "questionCount",
        "earnedBadges",
        "questions",
      ].sort(),
    );

    const questionKeys = [
      "id",
      "position",
      "questionType",
      "promptText",
      "promptImageUrl",
      "points",
      "options",
      "answerSlots",
      "answer",
    ].sort();
    for (const question of body.questions) {
      expect(Object.keys(question).sort()).toEqual(questionKeys);
    }
    const choiceView = findQuestion(body, choice.id);
    for (const option of choiceView.options) {
      expect(Object.keys(option).sort()).toEqual(["id", "label", "position"]);
    }
    expect(Object.keys(choiceView.answer ?? {}).sort()).toEqual(
      [
        "selectedOptionIds",
        "answers",
        "isCorrect",
        "scoreAwarded",
        "correctOptionIds",
        "expectedAnswers",
      ].sort(),
    );

    const textView = findQuestion(body, text.id);
    for (const slot of textView.answerSlots) {
      expect(Object.keys(slot).sort()).toEqual([
        "answerFormat",
        "fieldSize",
        "id",
        "slotIndex",
        "slotLabel",
      ]);
    }
    for (const answer of textView.answer?.answers ?? []) {
      expect(Object.keys(answer).sort()).toEqual(
        ["slotId", "answerText", "isSlotCorrect"].sort(),
      );
    }
    for (const expected of textView.answer?.expectedAnswers ?? []) {
      expect(Object.keys(expected).sort()).toEqual(
        ["slotId", "expectedAnswer"].sort(),
      );
    }
    expect(Object.keys(body.earnedBadges[0] ?? {}).sort()).toEqual(
      ["id", "badgeId", "title", "url", "earnedAt"].sort(),
    );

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
      [...collectKeys(body)].filter((key) => forbidden.includes(key)),
    ).toEqual([]);
  });

  test("documents the progress path and schemas in OpenAPI", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);
    const spec = await res.json<OpenApiDocument>();
    const path = spec.paths["/api/v1/worksheets/{worksheetId}/progress"];

    expect(path).toBeDefined();
    expect(Object.keys(path ?? {})).toEqual(["get"]);
    const operation = path?.get;
    expect(operation?.tags).toEqual(["worksheets"]);
    expect(operation?.security).toEqual(
      expect.arrayContaining([{ bearerAuth: [] }, { cookieAuth: [] }]),
    );
    expect(spec.components.securitySchemes).toEqual(
      expect.objectContaining({
        bearerAuth: expect.anything(),
        cookieAuth: expect.anything(),
      }),
    );
    expect(operation?.responses?.["401"]).toBeDefined();
    expect(operation?.responses?.["404"]).toBeDefined();

    const responseSchemaRef =
      operation?.responses?.["200"]?.content?.["application/json"]?.schema;
    const responseSchema = schemaWithProperty(
      spec,
      responseSchemaRef,
      "worksheetId",
    );
    expect(
      responseSchema,
      "the progress response schema must exist",
    ).toBeDefined();

    const topProperties = responseSchema?.properties ?? {};
    for (const key of [
      "worksheetId",
      "title",
      "status",
      "totalScore",
      "maxScore",
      "correctCount",
      "answeredCount",
      "questionCount",
      "earnedBadges",
      "questions",
    ]) {
      expect(topProperties).toHaveProperty(key);
    }

    const questionSchema = schemaWithProperty(
      spec,
      topProperties.questions?.items,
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

    const badgeSchema = schemaWithProperty(
      spec,
      topProperties.earnedBadges?.items,
      "badgeId",
    );
    expect(badgeSchema, "the earned badge schema must exist").toBeDefined();
    for (const key of ["id", "badgeId", "title", "url", "earnedAt"]) {
      expect(badgeSchema?.properties ?? {}).toHaveProperty(key);
    }
  });
});
