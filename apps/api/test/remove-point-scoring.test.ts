import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";
import { gradeQuestion } from "../src/utils/grade";

/**
 * Tests for the removal of point scoring.
 * Questions use correct answer counts only.
 */

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

type QuestionOptionJson = {
  id: string;
  label: string;
  position: number;
  isCorrect?: boolean;
};

type AnswerSlotJson = {
  id: string;
  slotIndex: number;
  slotLabel: string | null;
  expectedAnswer?: string | null;
};

type QuestionJson = {
  id: string;
  worksheetId: string;
  position: number;
  questionType: string;
  promptText: string | null;
  promptImageUrl: string | null;
  options: QuestionOptionJson[];
  answerSlots: AnswerSlotJson[];
};

type ProgressAnswerJson = {
  selectedOptionIds: string[];
  answers: Array<{
    slotId: string;
    answerText: string;
    isSlotCorrect: boolean | null;
  }>;
  isCorrect: boolean | null;
  correctOptionIds: string[];
  expectedAnswers: Array<{
    slotId: string;
    expectedAnswer: string | null;
  }>;
};

type ProgressQuestionJson = {
  id: string;
  position: number;
  questionType: string;
  promptText: string | null;
  promptImageUrl: string | null;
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
  answer: ProgressAnswerJson | null;
};

type ProgressJson = {
  worksheetId: string;
  title: string;
  status: string | null;
  correctCount: number;
  answeredCount: number;
  questionCount: number;
  earnedBadges: unknown[];
  questions: ProgressQuestionJson[];
};

type AnswerResponseJson = {
  question: ProgressQuestionJson;
  progress: {
    correctCount: number;
    answeredCount: number;
    questionCount: number;
  };
  earnedBadges: unknown[];
};

type ViewQuestionJson = {
  questionId: string;
  position: number;
  questionType: string;
  promptText: string | null;
  promptImageUrl: string | null;
  selectedOptionIds: string[];
  answers: Array<{
    slotId: string;
    answerText: string;
    isSlotCorrect: boolean | null;
  }>;
  isCorrect: boolean | null;
};

type ResultViewJson = {
  id: string;
  worksheetId: string;
  userId: string;
  status: string;
  correctCount: number;
  questionCount: number;
  questions: ViewQuestionJson[];
};

type OpenApiSchema = {
  properties?: Record<string, OpenApiSchema>;
  items?: OpenApiSchema;
  anyOf?: OpenApiSchema[];
  oneOf?: OpenApiSchema[];
  allOf?: OpenApiSchema[];
  additionalProperties?: OpenApiSchema | boolean;
};

type OpenApiDocument = {
  components: {
    schemas: Record<string, OpenApiSchema>;
  };
};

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
  return res.json<QuestionJson>();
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
  return res.json<{ id: string }>();
}

// Answer one question through the one-time graded answer route.
function answerQuestion(
  token: string,
  worksheetId: string,
  questionId: string,
  body: unknown,
) {
  return app.request(
    authRequest(
      `/api/v1/worksheets/${worksheetId}/questions/${questionId}/answer`,
      "POST",
      token,
      body,
    ),
    undefined,
    env,
  );
}

// Return the id of one option by label.
function optionId(question: QuestionJson, label: string) {
  const option = question.options.find((row) => row.label === label);
  if (!option) {
    throw new Error(`Question ${question.id} has no option ${label}`);
  }
  return option.id;
}

// Return the id of one answer slot by index.
function slotId(question: QuestionJson, slotIndex: number) {
  const slot = question.answerSlots.find((row) => row.slotIndex === slotIndex);
  if (!slot) {
    throw new Error(`Question ${question.id} has no slot ${slotIndex}`);
  }
  return slot.id;
}

// Find one question in a progress response by id.
function findProgressQuestion(body: ProgressJson, questionId: string) {
  const question = body.questions.find((row) => row.id === questionId);
  if (!question) {
    throw new Error(`The progress view has no question ${questionId}`);
  }
  return question;
}

// Find one question in a result view by id.
function findViewQuestion(view: ResultViewJson, questionId: string) {
  const question = view.questions.find((row) => row.questionId === questionId);
  if (!question) {
    throw new Error(`The result view has no question ${questionId}`);
  }
  return question;
}

// Create three questions: one correct choice, one incorrect choice,
// and one ungraded text question with a blank expected answer.
async function createCountFixture() {
  const owner = await signUp();
  const learner = await signUp();
  const worksheet = await createWorksheet(owner.token, "Scoring worksheet");
  const correct = await createQuestion(owner.token, worksheet.id, {
    position: 1,
    questionType: "single_choice",
    promptText: "Correct question",
    options: [
      { label: "3", position: 1, isCorrect: false },
      { label: "4", position: 2, isCorrect: true },
    ],
  });
  const incorrect = await createQuestion(owner.token, worksheet.id, {
    position: 2,
    questionType: "single_choice",
    promptText: "Incorrect question",
    options: [
      { label: "3", position: 1, isCorrect: false },
      { label: "4", position: 2, isCorrect: true },
    ],
  });
  const ungraded = await createQuestion(owner.token, worksheet.id, {
    position: 3,
    questionType: "short_text",
    promptText: "Ungraded question",
    answerSlots: [
      { slotIndex: 1, slotLabel: "Answer", expectedAnswer: "   " },
    ],
  });
  const submission = await startSubmission(learner.token, worksheet.id);
  return { owner, learner, worksheet, submission, correct, incorrect, ungraded };
}

// Answer the three questions of the count fixture.
async function answerCountFixture(fixture: Awaited<ReturnType<typeof createCountFixture>>) {
  const { learner, worksheet, correct, incorrect, ungraded } = fixture;
  const correctRes = await answerQuestion(
    learner.token,
    worksheet.id,
    correct.id,
    { optionIds: [optionId(correct, "4")] },
  );
  expect(correctRes.status).toBe(201);

  const incorrectRes = await answerQuestion(
    learner.token,
    worksheet.id,
    incorrect.id,
    { optionIds: [optionId(incorrect, "3")] },
  );
  expect(incorrectRes.status).toBe(201);

  const ungradedRes = await answerQuestion(
    learner.token,
    worksheet.id,
    ungraded.id,
    { answers: [{ slotId: slotId(ungraded, 1), answerText: "Anything" }] },
  );
  expect(ungradedRes.status).toBe(201);
}

// Collect every property name in one OpenAPI schema and its children.
function collectSchemaProperties(
  schema: OpenApiSchema | undefined,
  names = new Set<string>(),
): Set<string> {
  if (!schema || typeof schema !== "object") {
    return names;
  }
  if (schema.properties) {
    for (const [key, value] of Object.entries(schema.properties)) {
      names.add(key);
      collectSchemaProperties(value, names);
    }
  }
  collectSchemaProperties(schema.items, names);
  if (
    schema.additionalProperties &&
    typeof schema.additionalProperties === "object"
  ) {
    collectSchemaProperties(schema.additionalProperties, names);
  }
  for (const branch of [
    ...(schema.anyOf ?? []),
    ...(schema.oneOf ?? []),
    ...(schema.allOf ?? []),
  ]) {
    collectSchemaProperties(branch, names);
  }
  return names;
}

describe("removed point scoring", () => {
  test("creates, lists, views, and updates a question without a points field", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "No points worksheet");

    const createRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions`,
        "POST",
        user.token,
        {
          position: 1,
          questionType: "short_text",
          promptText: "Name the capital of France",
          answerSlots: [
            {
              slotIndex: 1,
              slotLabel: "Answer",
              expectedAnswer: "Paris",
            },
          ],
        },
      ),
      undefined,
      env,
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json<QuestionJson>();
    expect(created).not.toHaveProperty("points");

    const listRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions`,
        "GET",
        user.token,
      ),
      undefined,
      env,
    );
    expect(listRes.status).toBe(200);
    const list = await listRes.json<{ questions: QuestionJson[] }>();
    expect(list.questions).toHaveLength(1);
    expect(list.questions[0]).not.toHaveProperty("points");

    const viewRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${created.id}`,
        "GET",
        user.token,
      ),
      undefined,
      env,
    );
    expect(viewRes.status).toBe(200);
    expect(await viewRes.json<QuestionJson>()).not.toHaveProperty("points");

    const updateRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${created.id}`,
        "PATCH",
        user.token,
        { promptText: "Updated prompt" },
      ),
      undefined,
      env,
    );
    expect(updateRes.status).toBe(200);
    const updated = await updateRes.json<QuestionJson>();
    expect(updated.promptText).toBe("Updated prompt");
    expect(updated).not.toHaveProperty("points");
  });

  test("removes the points and score columns from the database schema", async () => {
    const questionColumns = await env.DB.prepare(
      "PRAGMA table_info(question)",
    ).all<{ name: string }>();
    expect(questionColumns.results.map((row) => row.name)).not.toContain(
      "points",
    );

    const submissionColumns = await env.DB.prepare(
      "PRAGMA table_info(question_submission)",
    ).all<{ name: string }>();
    expect(submissionColumns.results.map((row) => row.name)).not.toContain(
      "score_awarded",
    );
  });

  test("returns correct counts and no score fields in the learner progress view", async () => {
    const fixture = await createCountFixture();
    await answerCountFixture(fixture);

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${fixture.worksheet.id}/progress`,
        "GET",
        fixture.learner.token,
      ),
      undefined,
      env,
    );
    expect(res.status).toBe(200);
    const body = await res.json<ProgressJson>();

    expect(body.correctCount).toBe(1);
    expect(body.answeredCount).toBe(3);
    expect(body.questionCount).toBe(3);
    expect(body).not.toHaveProperty("totalScore");
    expect(body).not.toHaveProperty("maxScore");

    for (const question of body.questions) {
      expect(question).not.toHaveProperty("points");
      expect(question.answer).not.toBeNull();
      expect(question.answer).not.toHaveProperty("scoreAwarded");
    }

    const correctAnswer = findProgressQuestion(body, fixture.correct.id).answer;
    expect(correctAnswer?.isCorrect).toBe(true);

    const incorrectAnswer = findProgressQuestion(
      body,
      fixture.incorrect.id,
    ).answer;
    expect(incorrectAnswer?.isCorrect).toBe(false);

    const ungradedAnswer = findProgressQuestion(
      body,
      fixture.ungraded.id,
    ).answer;
    expect(ungradedAnswer?.isCorrect).toBeNull();
    expect(ungradedAnswer?.answers).toEqual([
      {
        slotId: slotId(fixture.ungraded, 1),
        answerText: "Anything",
        isSlotCorrect: null,
      },
    ]);
  });

  test("returns correct counts and no score fields in the answer response tally", async () => {
    const fixture = await createCountFixture();
    const { learner, worksheet, correct, incorrect, ungraded } = fixture;

    const correctRes = await answerQuestion(
      learner.token,
      worksheet.id,
      correct.id,
      { optionIds: [optionId(correct, "4")] },
    );
    expect(correctRes.status).toBe(201);
    const correctBody = await correctRes.json<AnswerResponseJson>();
    expect(correctBody.question).not.toHaveProperty("points");
    expect(correctBody.question.answer).not.toHaveProperty("scoreAwarded");
    expect(correctBody.progress).toEqual({
      correctCount: 1,
      answeredCount: 1,
      questionCount: 3,
    });

    const incorrectRes = await answerQuestion(
      learner.token,
      worksheet.id,
      incorrect.id,
      { optionIds: [optionId(incorrect, "3")] },
    );
    expect(incorrectRes.status).toBe(201);
    const incorrectBody = await incorrectRes.json<AnswerResponseJson>();
    expect(incorrectBody.progress).toEqual({
      correctCount: 1,
      answeredCount: 2,
      questionCount: 3,
    });

    const ungradedRes = await answerQuestion(
      learner.token,
      worksheet.id,
      ungraded.id,
      { answers: [{ slotId: slotId(ungraded, 1), answerText: "Anything" }] },
    );
    expect(ungradedRes.status).toBe(201);
    const ungradedBody = await ungradedRes.json<AnswerResponseJson>();
    expect(ungradedBody.question.answer?.isCorrect).toBeNull();
    expect(ungradedBody.question.answer).not.toHaveProperty("scoreAwarded");
    expect(ungradedBody.progress).toEqual({
      correctCount: 1,
      answeredCount: 3,
      questionCount: 3,
    });
  });

  test("returns correct counts and no score fields in the submission result view", async () => {
    const fixture = await createCountFixture();
    await answerCountFixture(fixture);

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${fixture.worksheet.id}/submissions/${fixture.submission.id}`,
        "GET",
        fixture.learner.token,
      ),
      undefined,
      env,
    );
    expect(res.status).toBe(200);
    const view = await res.json<ResultViewJson>();

    expect(view.correctCount).toBe(1);
    expect(view.questionCount).toBe(3);
    expect(view).not.toHaveProperty("totalScore");
    for (const question of view.questions) {
      expect(question).not.toHaveProperty("points");
      expect(question).not.toHaveProperty("scoreAwarded");
    }
    expect(findViewQuestion(view, fixture.correct.id).isCorrect).toBe(true);
    expect(findViewQuestion(view, fixture.incorrect.id).isCorrect).toBe(false);
    expect(findViewQuestion(view, fixture.ungraded.id).isCorrect).toBeNull();
  });

  test("updates a question after a submission without a points lock", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Lock worksheet");
    const question = await createQuestion(owner.token, worksheet.id, {
      position: 1,
      questionType: "short_text",
      promptText: "Before submission",
      points: 1,
      answerSlots: [
        { slotIndex: 1, slotLabel: "Answer", expectedAnswer: "Paris" },
      ],
    });
    await startSubmission(learner.token, worksheet.id);
    const answerRes = await answerQuestion(
      learner.token,
      worksheet.id,
      question.id,
      { answers: [{ slotId: slotId(question, 1), answerText: "Paris" }] },
    );
    expect(answerRes.status).toBe(201);

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        owner.token,
        { promptText: "After submission", points: 5 },
      ),
      undefined,
      env,
    );
    expect(res.status).toBe(200);
    const body = await res.json<QuestionJson>();
    expect(body.promptText).toBe("After submission");
    expect(body).not.toHaveProperty("points");
  });

  test("omits removed score fields from the OpenAPI document", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);
    const spec = await res.json<OpenApiDocument>();

    const propertyNames = new Set<string>();
    for (const schema of Object.values(spec.components.schemas)) {
      collectSchemaProperties(schema, propertyNames);
    }
    for (const removed of [
      "points",
      "scoreAwarded",
      "totalScore",
      "maxScore",
    ]) {
      expect(propertyNames, removed).not.toContain(removed);
    }

    const progress = spec.components.schemas.Progress?.properties ?? {};
    expect(progress).toHaveProperty("correctCount");
    expect(progress).toHaveProperty("questionCount");
    expect(progress).not.toHaveProperty("totalScore");
    expect(progress).not.toHaveProperty("maxScore");

    const resultView = spec.components.schemas.ResultView?.properties ?? {};
    expect(resultView).toHaveProperty("correctCount");
    expect(resultView).toHaveProperty("questionCount");
    expect(resultView).not.toHaveProperty("totalScore");
  });

  test("grades answers without a score field", () => {
    const choice = gradeQuestion({
      questionType: "single_choice",
      correctOptionIds: ["option-1"],
      selectedOptionIds: ["option-1"],
      slots: [],
      answers: [],
    } as Parameters<typeof gradeQuestion>[0]);
    expect(choice).not.toHaveProperty("scoreAwarded");
    expect(choice.isCorrect).toBe(true);
    expect(choice.slotGrades).toEqual([]);

    const text = gradeQuestion({
      questionType: "short_text",
      correctOptionIds: [],
      selectedOptionIds: [],
      slots: [{ id: "slot-1", expectedAnswer: "   " }],
      answers: [{ slotId: "slot-1", answerText: "Any answer" }],
    } as Parameters<typeof gradeQuestion>[0]);
    expect(text).not.toHaveProperty("scoreAwarded");
    expect(text.isCorrect).toBeNull();
    expect(text.slotGrades).toEqual([
      { slotId: "slot-1", isSlotCorrect: null },
    ]);
  });
});
