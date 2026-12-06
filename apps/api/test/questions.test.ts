import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

/**
 * Tests for the question endpoints of issue #9.
 *
 * The question endpoints are sub-resources of the worksheets:
 *   POST   /api/v1/worksheets/{worksheetId}/questions
 *   GET    /api/v1/worksheets/{worksheetId}/questions
 *   GET    /api/v1/worksheets/{worksheetId}/questions/{id}
 *   PATCH  /api/v1/worksheets/{worksheetId}/questions/{id}
 *   DELETE /api/v1/worksheets/{worksheetId}/questions/{id}
 *
 * The list and view endpoints have two views. The worksheet owner gets
 * the owner view with the answers. Every other authenticated user gets
 * the student view without the answers. The answers are the correct
 * flags of the options and the expected answers of the answer slots.
 */

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

// Shape of a question option in an owner view response.
type QuestionOption = {
  id: string;
  label: string;
  position: number;
  isCorrect?: boolean;
};

// Shape of a question answer slot in an owner view response.
type AnswerSlot = {
  id: string;
  slotIndex: number;
  slotLabel: string | null;
  expectedAnswer?: string | null;
};

// Shape of a question in a response.
type Question = {
  id: string;
  worksheetId: string;
  position: number;
  questionType: string;
  promptText: string | null;
  promptImageUrl: string | null;
  points: number;
  createdAt: string;
  updatedAt: string;
  options: QuestionOption[];
  answerSlots: AnswerSlot[];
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
function authRequest(path: string, method: string, token: string, body?: unknown) {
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

// Sign up a new user. Return the bearer token and the user id.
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
  expect(res.status, "POST /api/v1/worksheets must create the worksheet").toBe(201);
  return res.json<{ id: string }>();
}

// Create one short text question. Return the response body.
async function createQuestion(token: string, worksheetId: string, position: number) {
  const res = await app.request(
    authRequest(`/api/v1/worksheets/${worksheetId}/questions`, "POST", token, {
      position,
      questionType: "short_text",
      promptText: `Prompt ${position}`,
      points: 1,
      answerSlots: [
        {
          slotIndex: 1,
          slotLabel: "Answer",
          expectedAnswer: `Expected ${position}`,
        },
      ],
    }),
    undefined,
    env,
  );
  expect(
    res.status,
    "POST /api/v1/worksheets/{id}/questions must create the question",
  ).toBe(201);
  return res.json<Question>();
}

// Insert one worksheet submission header directly into the database.
// No submission endpoint exists yet, so the tests bypass the API. See
// issue #12 for the columns.
async function insertWorksheetSubmission(
  userId: string,
  worksheetId: string,
) {
  const id = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO worksheet_submissions (id, worksheet_id, user_id, status) " +
      "VALUES (?, ?, ?, 'in_progress')",
  )
    .bind(id, worksheetId, userId)
    .run();
  return id;
}

// Insert one question submission directly into the database. One row
// makes the points of the question read-only.
async function insertQuestionSubmission(
  worksheetSubmissionId: string,
  questionId: string,
) {
  const id = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO question_submissions (id, worksheet_submission_id, question_id) " +
      "VALUES (?, ?, ?)",
  )
    .bind(id, worksheetSubmissionId, questionId)
    .run();
  return id;
}

// Create the fixture of the points lock tests: one worksheet with one
// question and one submission of a second user.
async function createQuestionWithSubmission() {
  const owner = await signUp();
  const learner = await signUp();
  const worksheet = await createWorksheet(owner.token, "My worksheet");
  const question = await createQuestion(owner.token, worksheet.id, 1);
  const submissionId = await insertWorksheetSubmission(
    learner.userId,
    worksheet.id,
  );
  await insertQuestionSubmission(submissionId, question.id);
  return { owner, worksheet, question };
}

describe("questions", () => {
  test("rejects unauthenticated requests with 401", async () => {
    const requests: Array<[string, string, unknown]> = [
      ["GET", "/api/v1/worksheets/some-id/questions", undefined],
      ["GET", "/api/v1/worksheets/some-id/questions/some-id", undefined],
      [
        "POST",
        "/api/v1/worksheets/some-id/questions",
        { position: 1, questionType: "short_text", points: 1 },
      ],
      ["PATCH", "/api/v1/worksheets/some-id/questions/some-id", { points: 2 }],
      ["DELETE", "/api/v1/worksheets/some-id/questions/some-id", undefined],
    ];

    for (const [method, path, body] of requests) {
      const res = await app.request(jsonRequest(path, method, body), undefined, env);
      expect(res.status, `${method} ${path}`).toBe(401);
      // Every error body is JSON, so a client can always parse it.
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(await res.json()).toEqual({ error: "Unauthorized" });
    }
  });

  test("answers an unknown path under /api/v1 with 404 without a session", async () => {
    const res = await app.request(
      jsonRequest("/api/v1/no-such-path", "GET"),
      undefined,
      env,
    );

    // The session middleware covers the worksheets paths only. An
    // unknown path matches no route and no middleware, so the response
    // is 404, not 401.
    expect(res.status).toBe(404);
  });

  test("returns the same worksheet 404 body as the list for one question", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest(
        "/api/v1/worksheets/no-such-worksheet/questions/some-id",
        "GET",
        user.token,
      ),
      undefined,
      env,
    );

    // The single view answers the same worksheet condition with the
    // same body as the list endpoint.
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Worksheet not found" });
  });

  test("creates a short text question with answer slots", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
        position: 1,
        questionType: "short_text",
        promptText: "Name the capital of France",
        points: 5,
        answerSlots: [
          {
            slotIndex: 1,
            slotLabel: "Answer",
            expectedAnswer: "Paris",
          },
        ],
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<Question>();
    expect(body.id).toBeTruthy();
    expect(body.worksheetId).toBe(worksheet.id);
    expect(body.position).toBe(1);
    expect(body.questionType).toBe("short_text");
    expect(body.promptText).toBe("Name the capital of France");
    expect(body.points).toBe(5);
    expect(body.answerSlots).toHaveLength(1);
    expect(body.answerSlots[0].slotIndex).toBe(1);
    expect(body.answerSlots[0].slotLabel).toBe("Answer");
    expect(body.answerSlots[0].expectedAnswer).toBe("Paris");
    expect(body.options).toEqual([]);
    // deleted_at is an internal column. The API must not expose it.
    expect(body).not.toHaveProperty("deletedAt");
  });

  test("creates a single choice question with options", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
        position: 2,
        questionType: "single_choice",
        promptText: "Pick the even number",
        points: 3,
        options: [
          { label: "1", position: 1, isCorrect: false },
          { label: "2", position: 2, isCorrect: true },
          { label: "3", position: 3, isCorrect: false },
        ],
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<Question>();
    expect(body.questionType).toBe("single_choice");
    expect(body.options).toHaveLength(3);
    expect(body.options[1].label).toBe("2");
    expect(body.options[1].isCorrect).toBe(true);
    expect(body.answerSlots).toEqual([]);
  });

  test("rejects a create without required fields", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");

    const cases = [
      { points: 1, answerSlots: [{ slotIndex: 1 }] },
      { position: 1, points: 1, answerSlots: [{ slotIndex: 1 }] },
      {
        position: 1,
        questionType: "short_text",
        answerSlots: [{ slotIndex: 1 }],
      },
    ];

    for (const body of cases) {
      const res = await app.request(
        authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, body),
        undefined,
        env,
      );
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  test("rejects a create with an invalid question type", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
        position: 1,
        questionType: "essay",
        points: 1,
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
  });

  test("rejects a choice question without options", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");

    const types = ["single_choice", "multiple_choice"];

    for (const questionType of types) {
      const res = await app.request(
        authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
          position: 1,
          questionType,
          points: 1,
        }),
        undefined,
        env,
      );
      expect(res.status, questionType).toBe(400);
    }
  });

  test("rejects a text question without answer slots", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");

    const types = ["short_text", "multi_text"];

    for (const questionType of types) {
      const res = await app.request(
        authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
          position: 1,
          questionType,
          points: 1,
        }),
        undefined,
        env,
      );
      expect(res.status, questionType).toBe(400);
    }
  });

  test("rejects a single choice question without a correct option", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
        position: 1,
        questionType: "single_choice",
        points: 1,
        options: [
          { label: "1", position: 1, isCorrect: false },
          { label: "2", position: 2, isCorrect: false },
        ],
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
  });

  test("creates a multiple choice question with 20 options", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");

    // 20 options bind 100 parameters in one bulk INSERT. 100 is the D1
    // limit per statement, so 20 options is the largest allowed size.
    const options = Array.from({ length: 20 }, (_, index) => ({
      label: `Option ${index + 1}`,
      position: index + 1,
      isCorrect: index === 0,
    }));

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
        position: 1,
        questionType: "multiple_choice",
        points: 1,
        options,
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<Question>();
    expect(body.options).toHaveLength(20);
  });

  test("rejects a create with more than 20 options", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");

    const options = Array.from({ length: 21 }, (_, index) => ({
      label: `Option ${index + 1}`,
      position: index + 1,
      isCorrect: index === 0,
    }));

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
        position: 1,
        questionType: "multiple_choice",
        points: 1,
        options,
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
  });

  test("creates a multi text question with 20 answer slots", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");

    // 20 answer slots bind 100 parameters in one bulk INSERT. 100 is
    // the D1 limit per statement, so 20 slots is the largest allowed size.
    const answerSlots = Array.from({ length: 20 }, (_, index) => ({
      slotIndex: index + 1,
      slotLabel: `Label ${index + 1}`,
      expectedAnswer: `Expected ${index + 1}`,
    }));

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
        position: 1,
        questionType: "multi_text",
        points: 1,
        answerSlots,
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<Question>();
    expect(body.answerSlots).toHaveLength(20);
  });

  test("rejects a create with more than 20 answer slots", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");

    const answerSlots = Array.from({ length: 21 }, (_, index) => ({
      slotIndex: index + 1,
      slotLabel: `Label ${index + 1}`,
      expectedAnswer: `Expected ${index + 1}`,
    }));

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
        position: 1,
        questionType: "multi_text",
        points: 1,
        answerSlots,
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
  });

  test("rejects a create for a missing worksheet with 404", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest("/api/v1/worksheets/no-such-worksheet/questions", "POST", user.token, {
        position: 1,
        questionType: "short_text",
        points: 1,
        answerSlots: [{ slotIndex: 1 }],
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
    // Every error body is JSON, so a client can always parse it.
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ error: "Worksheet not found" });
  });

  test("rejects a create for a worksheet of another user with 404", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const worksheet = await createWorksheet(alice.token, "Alice worksheet");

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", bob.token, {
        position: 1,
        questionType: "short_text",
        points: 1,
        answerSlots: [{ slotIndex: 1 }],
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
  });

  test("rejects a create for a soft-deleted worksheet with 404", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "To delete");

    const deleteRes = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
        position: 1,
        questionType: "short_text",
        points: 1,
        answerSlots: [{ slotIndex: 1 }],
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
  });

  test("limits the questions per worksheet to 50", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");

    for (let position = 1; position <= 50; position++) {
      const res = await app.request(
        authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
          position,
          questionType: "short_text",
          points: 1,
          answerSlots: [{ slotIndex: 1 }],
        }),
        undefined,
        env,
      );
      expect(res.status, `question ${position} must be created`).toBe(201);
    }

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
        position: 51,
        questionType: "short_text",
        points: 1,
        answerSlots: [{ slotIndex: 1 }],
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
  });

  test("lists all questions of a worksheet without pagination", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    await createQuestion(user.token, worksheet.id, 1);
    await createQuestion(user.token, worksheet.id, 2);
    await createQuestion(user.token, worksheet.id, 3);

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<{ questions: Question[] }>();
    expect(body.questions).toHaveLength(3);
    // No pagination. The response has no page, limit, or total field.
    expect(body).not.toHaveProperty("page");
    expect(body).not.toHaveProperty("limit");
    expect(body).not.toHaveProperty("total");
  });

  test("orders the list by position", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const third = await createQuestion(user.token, worksheet.id, 3);
    const first = await createQuestion(user.token, worksheet.id, 1);
    const second = await createQuestion(user.token, worksheet.id, 2);

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<{ questions: Question[] }>();
    expect(body.questions.map((question) => question.id)).toEqual([
      first.id,
      second.id,
      third.id,
    ]);
  });

  test("returns the owner view with answers to the worksheet owner", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    await createQuestion(user.token, worksheet.id, 1);

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<{ questions: Question[] }>();
    const question = body.questions[0];
    // The owner view contains the expected answer of the slot.
    expect(question.answerSlots[0].expectedAnswer).toBe("Expected 1");
  });

  test("returns the student view without answers to another user", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const worksheet = await createWorksheet(alice.token, "Alice worksheet");
    await createQuestion(alice.token, worksheet.id, 1);

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "GET", bob.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<{ questions: Question[] }>();
    expect(body.questions).toHaveLength(1);
    const question = body.questions[0];
    // The student view hides the answers. The slot stays visible.
    expect(question.answerSlots[0]).not.toHaveProperty("expectedAnswer");
    expect(question.answerSlots[0].slotIndex).toBe(1);
    expect(question.options).toEqual([]);
  });

  test("returns the owner view of one question with answers", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createQuestion(user.token, worksheet.id, 1);

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "GET",
        user.token,
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Question>();
    expect(body.id).toBe(question.id);
    expect(body.answerSlots[0].expectedAnswer).toBe("Expected 1");
  });

  test("returns the student view of one question without answers", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const worksheet = await createWorksheet(alice.token, "Alice worksheet");
    const question = await createQuestion(alice.token, worksheet.id, 1);

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "GET",
        bob.token,
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Question>();
    expect(body.id).toBe(question.id);
    expect(body.answerSlots[0]).not.toHaveProperty("expectedAnswer");
  });

  test("hides the student view of a choice question without answers", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const worksheet = await createWorksheet(alice.token, "Alice worksheet");

    const createRes = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", alice.token, {
        position: 1,
        questionType: "multiple_choice",
        promptText: "Pick the prime numbers",
        points: 2,
        options: [
          { label: "2", position: 1, isCorrect: true },
          { label: "4", position: 2, isCorrect: false },
          { label: "5", position: 3, isCorrect: true },
        ],
      }),
      undefined,
      env,
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json<Question>();

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${created.id}`,
        "GET",
        bob.token,
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Question>();
    // The student view hides the correct flags. The options stay visible.
    expect(body.options).toHaveLength(3);
    for (const option of body.options) {
      expect(option).not.toHaveProperty("isCorrect");
    }
  });

  test("updates an owned question", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createQuestion(user.token, worksheet.id, 1);

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        user.token,
        { promptText: "New prompt", points: 10 },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Question>();
    expect(body.id).toBe(question.id);
    expect(body.promptText).toBe("New prompt");
    expect(body.points).toBe(10);
  });

  test("rejects an update from a user who does not own the worksheet", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const worksheet = await createWorksheet(alice.token, "Alice worksheet");
    const question = await createQuestion(alice.token, worksheet.id, 1);

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        bob.token,
        { points: 10 },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
  });

  test("deletes an owned question and returns 204", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createQuestion(user.token, worksheet.id, 1);

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "DELETE",
        user.token,
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(204);
  });

  test("rejects a delete from a user who does not own the worksheet", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const worksheet = await createWorksheet(alice.token, "Alice worksheet");
    const question = await createQuestion(alice.token, worksheet.id, 1);

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "DELETE",
        bob.token,
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
  });

  test("hides a soft-deleted question from the list", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const keep = await createQuestion(user.token, worksheet.id, 1);
    const remove = await createQuestion(user.token, worksheet.id, 2);

    const deleteRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${remove.id}`,
        "DELETE",
        user.token,
      ),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<{ questions: Question[] }>();
    expect(body.questions).toHaveLength(1);
    expect(body.questions[0].id).toBe(keep.id);
  });

  test("hides a soft-deleted question from the view", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createQuestion(user.token, worksheet.id, 1);

    const deleteRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "DELETE",
        user.token,
      ),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "GET",
        user.token,
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Question not found" });
  });

  test("rejects an update of a soft-deleted question", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createQuestion(user.token, worksheet.id, 1);

    const deleteRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "DELETE",
        user.token,
      ),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        user.token,
        { points: 10 },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
  });

  test("hides the questions of a soft-deleted worksheet from the list", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "To delete");
    await createQuestion(user.token, worksheet.id, 1);

    const deleteRes = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
  });
});

/**
 * Points lock tests of issue #12.
 *
 * The points of a question become read-only after the first submission.
 * No submission endpoint exists yet, so the fixture inserts the
 * submission rows directly through the D1 binding.
 */
describe("question points lock", () => {
  test("rejects a changed points value after a submission", async () => {
    const { owner, worksheet, question } = await createQuestionWithSubmission();

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        owner.token,
        { points: 2 },
      ),
      undefined,
      env,
    );

    // The question has one submission, so the points are read-only.
    expect(res.status).toBe(400);
  });

  test("accepts the same points value after a submission", async () => {
    const { owner, worksheet, question } = await createQuestionWithSubmission();

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        owner.token,
        { points: 1 },
      ),
      undefined,
      env,
    );

    // Only a changed value is rejected. The same value stays allowed.
    expect(res.status).toBe(200);
    const body = await res.json<Question>();
    expect(body.points).toBe(1);
  });

  test("accepts an update of another field after a submission", async () => {
    const { owner, worksheet, question } = await createQuestionWithSubmission();

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        owner.token,
        { promptText: "New prompt" },
      ),
      undefined,
      env,
    );

    // The lock covers the points only. Other fields stay editable.
    expect(res.status).toBe(200);
    const body = await res.json<Question>();
    expect(body.promptText).toBe("New prompt");
    expect(body.points).toBe(1);
  });
});

/**
 * Server-assigned create position tests of issue #39.
 *
 * The create endpoint accepts a request without a position. The API
 * then assigns the position itself: the largest active position of the
 * worksheet plus 1. An empty worksheet assigns position 1. A request
 * with an explicit position keeps the current behavior.
 */
describe("server-assigned create position", () => {
  // Create one short text question without a position. Return the
  // response. The caller checks the status.
  function createWithoutPosition(token: string, worksheetId: string) {
    return app.request(
      authRequest(`/api/v1/worksheets/${worksheetId}/questions`, "POST", token, {
        questionType: "short_text",
        promptText: "Server position",
        points: 1,
        answerSlots: [{ slotIndex: 1, slotLabel: "Answer" }],
      }),
      undefined,
      env,
    );
  }

  test("assigns position 1 on an empty worksheet", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");

    const res = await createWithoutPosition(user.token, worksheet.id);

    expect(res.status).toBe(201);
    const body = await res.json<Question>();
    expect(body.position).toBe(1);
  });

  test("assigns the next position after an existing question", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    await createQuestion(user.token, worksheet.id, 1);

    const res = await createWithoutPosition(user.token, worksheet.id);

    expect(res.status).toBe(201);
    const body = await res.json<Question>();
    expect(body.position).toBe(2);
  });

  test("assigns the next position after a soft delete", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    await createQuestion(user.token, worksheet.id, 1);
    const second = await createQuestion(user.token, worksheet.id, 2);
    await createQuestion(user.token, worksheet.id, 3);

    const deleteRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${second.id}`,
        "DELETE",
        user.token,
      ),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const res = await createWithoutPosition(user.token, worksheet.id);

    // The largest active position is 3, not the count 2. The soft
    // delete of position 2 does not shrink the next position.
    expect(res.status).toBe(201);
    const body = await res.json<Question>();
    expect(body.position).toBe(4);
  });

  test("keeps an explicit position unchanged", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
        position: 7,
        questionType: "short_text",
        promptText: "Explicit position",
        points: 1,
        answerSlots: [{ slotIndex: 1, slotLabel: "Answer" }],
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<Question>();
    expect(body.position).toBe(7);
  });

  test("rejects a create with a position below 1", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");

    for (const position of [0, -1]) {
      const res = await app.request(
        authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
          position,
          questionType: "short_text",
          promptText: "Invalid position",
          points: 1,
          answerSlots: [{ slotIndex: 1, slotLabel: "Answer" }],
        }),
        undefined,
        env,
      );
      expect(res.status, `position ${position}`).toBe(400);
    }
  });
});

/**
 * Unique active position tests.
 *
 * A unique partial index forbids two active questions of one worksheet
 * with the same position. Soft-deleted rows are not indexed, so a new
 * question can reuse the position of a soft-deleted one. A server
 * assigned create retries when a concurrent create claims its position.
 */
describe("unique active position", () => {
  test("rejects a create with an explicit duplicate position", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    await createQuestion(user.token, worksheet.id, 1);

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
        position: 1,
        questionType: "short_text",
        promptText: "Duplicate position",
        points: 1,
        answerSlots: [{ slotIndex: 1, slotLabel: "Answer" }],
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Position already in use" });
  });

  test("rejects an update to a duplicate position", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const first = await createQuestion(user.token, worksheet.id, 1);
    await createQuestion(user.token, worksheet.id, 2);

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${first.id}`,
        "PATCH",
        user.token,
        { position: 2 },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Position already in use" });
  });

  test("allows reusing the position of a soft-deleted question", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const removed = await createQuestion(user.token, worksheet.id, 1);

    const deleteRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${removed.id}`,
        "DELETE",
        user.token,
      ),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
        questionType: "short_text",
        promptText: "Reused position",
        points: 1,
        answerSlots: [{ slotIndex: 1, slotLabel: "Answer" }],
      }),
      undefined,
      env,
    );

    // The soft-deleted row is not indexed, so the create assigns
    // position 1 again.
    expect(res.status).toBe(201);
    const body = await res.json<Question>();
    expect(body.position).toBe(1);
  });

  test("assigns distinct positions to two concurrent creates", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");

    function createWithoutPosition() {
      return app.request(
        authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
          questionType: "short_text",
          promptText: "Concurrent create",
          points: 1,
          answerSlots: [{ slotIndex: 1, slotLabel: "Answer" }],
        }),
        undefined,
        env,
      );
    }

    // Both creates read the same max of the empty worksheet. The loser
    // of the position race retries and inserts one position later.
    const [a, b] = await Promise.all([
      createWithoutPosition(),
      createWithoutPosition(),
    ]);

    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    const bodyA = await a.json<Question>();
    const bodyB = await b.json<Question>();
    expect(new Set([bodyA.position, bodyB.position])).toEqual(
      new Set([1, 2]),
    );
  });
});

/**
 * Answer slot update tests of issue #61.
 *
 * The PATCH endpoint accepts an optional answerSlots array for text
 * questions. The body must list every active slot of the question,
 * keyed by slotIndex. The update writes slot_label and expected_answer
 * of the matched rows. slot_index, question_id, and created_at stay
 * unchanged.
 */
describe("answer slot updates", () => {
  // Create one multi text question with two slots. Return the response
  // body.
  async function createTwoSlotQuestion(token: string, worksheetId: string) {
    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheetId}/questions`, "POST", token, {
        position: 1,
        questionType: "multi_text",
        promptText: "Fill the gaps",
        points: 1,
        answerSlots: [
          { slotIndex: 1, slotLabel: "Label 1", expectedAnswer: "Expected 1" },
          { slotIndex: 2, slotLabel: "Label 2", expectedAnswer: "Expected 2" },
        ],
      }),
      undefined,
      env,
    );
    expect(res.status, "create must build the two slot question").toBe(201);
    return res.json<Question>();
  }

  // Fetch the owner view of one question.
  async function getOwnerView(
    token: string,
    worksheetId: string,
    questionId: string,
  ) {
    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheetId}/questions/${questionId}`,
        "GET",
        token,
      ),
      undefined,
      env,
    );
    expect(res.status, "owner view must answer 200").toBe(200);
    return res.json<Question>();
  }

  test("updates the labels and expected answers of the slots", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createTwoSlotQuestion(user.token, worksheet.id);

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        user.token,
        {
          answerSlots: [
            { slotIndex: 1, slotLabel: "New label 1", expectedAnswer: "New 1" },
            { slotIndex: 2, slotLabel: "New label 2", expectedAnswer: "New 2" },
          ],
        },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Question>();
    // The slot rows keep their identity and slot_index.
    expect(body.answerSlots).toHaveLength(2);
    expect(body.answerSlots[0].id).toBe(question.answerSlots[0].id);
    expect(body.answerSlots[0].slotIndex).toBe(1);
    expect(body.answerSlots[0].slotLabel).toBe("New label 1");
    expect(body.answerSlots[0].expectedAnswer).toBe("New 1");
    expect(body.answerSlots[1].id).toBe(question.answerSlots[1].id);
    expect(body.answerSlots[1].slotIndex).toBe(2);
    expect(body.answerSlots[1].slotLabel).toBe("New label 2");
    expect(body.answerSlots[1].expectedAnswer).toBe("New 2");

    // The owner view shows the new values after the update.
    const view = await getOwnerView(user.token, worksheet.id, question.id);
    expect(view.answerSlots[0].slotLabel).toBe("New label 1");
    expect(view.answerSlots[0].expectedAnswer).toBe("New 1");
    expect(view.answerSlots[1].slotLabel).toBe("New label 2");
    expect(view.answerSlots[1].expectedAnswer).toBe("New 2");
  });

  test("sets a slot label and an expected answer back to null", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createQuestion(user.token, worksheet.id, 1);
    expect(question.answerSlots[0].slotLabel).toBe("Answer");
    expect(question.answerSlots[0].expectedAnswer).toBe("Expected 1");

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        user.token,
        {
          answerSlots: [{ slotIndex: 1, slotLabel: null, expectedAnswer: null }],
        },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Question>();
    expect(body.answerSlots[0].slotLabel).toBeNull();
    expect(body.answerSlots[0].expectedAnswer).toBeNull();

    const view = await getOwnerView(user.token, worksheet.id, question.id);
    expect(view.answerSlots[0].slotLabel).toBeNull();
    expect(view.answerSlots[0].expectedAnswer).toBeNull();
  });

  test("rejects unknown, missing, or duplicate slot indexes", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createTwoSlotQuestion(user.token, worksheet.id);

    const cases: Array<[string, unknown[]]> = [
      ["unknown slotIndex", [{ slotIndex: 3, slotLabel: "X" }]],
      [
        "missing slotIndex",
        [{ slotIndex: 1, slotLabel: "Only slot one" }],
      ],
      [
        "duplicate slotIndex",
        [
          { slotIndex: 1, slotLabel: "First" },
          { slotIndex: 1, slotLabel: "Second" },
        ],
      ],
    ];

    for (const [reason, answerSlots] of cases) {
      const res = await app.request(
        authRequest(
          `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
          "PATCH",
          user.token,
          { answerSlots },
        ),
        undefined,
        env,
      );
      expect(res.status, reason).toBe(400);

      // A rejected update changes nothing.
      const view = await getOwnerView(user.token, worksheet.id, question.id);
      expect(view.answerSlots[0].slotLabel, reason).toBe("Label 1");
      expect(view.answerSlots[0].expectedAnswer, reason).toBe("Expected 1");
      expect(view.answerSlots[1].slotLabel, reason).toBe("Label 2");
      expect(view.answerSlots[1].expectedAnswer, reason).toBe("Expected 2");
    }
  });

  test("rejects answer slots on a choice question", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");

    const createRes = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
        position: 1,
        questionType: "single_choice",
        promptText: "Pick one",
        points: 1,
        options: [
          { label: "1", position: 1, isCorrect: false },
          { label: "2", position: 2, isCorrect: true },
        ],
      }),
      undefined,
      env,
    );
    expect(createRes.status).toBe(201);
    const question = await createRes.json<Question>();

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        user.token,
        {
          answerSlots: [{ slotIndex: 1, slotLabel: "No slot here" }],
        },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
  });

  test("rejects answer slot updates from a user who does not own the worksheet", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const worksheet = await createWorksheet(alice.token, "Alice worksheet");
    const question = await createQuestion(alice.token, worksheet.id, 1);

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        bob.token,
        {
          answerSlots: [{ slotIndex: 1, slotLabel: "Bob label" }],
        },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(404);

    // A rejected update changes nothing.
    const view = await getOwnerView(alice.token, worksheet.id, question.id);
    expect(view.answerSlots[0].slotLabel).toBe("Answer");
    expect(view.answerSlots[0].expectedAnswer).toBe("Expected 1");
  });
});

/**
 * Option update tests of issue #62.
 *
 * The PATCH endpoint accepts an optional options array for choice
 * questions. The body must list every option of the question, keyed
 * by id. The update writes the label and the correct mark of the
 * matched rows. position, question_id, and created_at stay unchanged.
 * There is no lock after submissions: the API does not regrade
 * already submitted answers.
 */
describe("option updates", () => {
  // Create one choice question with two options. Option 1 is the
  // correct one. Return the response body.
  async function createChoiceQuestion(
    token: string,
    worksheetId: string,
    questionType: "single_choice" | "multiple_choice",
  ) {
    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheetId}/questions`, "POST", token, {
        position: 1,
        questionType,
        promptText: "Pick the right option",
        points: 1,
        options: [
          { label: "Option 1", position: 1, isCorrect: true },
          { label: "Option 2", position: 2, isCorrect: false },
        ],
      }),
      undefined,
      env,
    );
    expect(res.status, "create must build the choice question").toBe(201);
    return res.json<Question>();
  }

  // Fetch the owner view of one question.
  async function getOwnerView(
    token: string,
    worksheetId: string,
    questionId: string,
  ) {
    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheetId}/questions/${questionId}`,
        "GET",
        token,
      ),
      undefined,
      env,
    );
    expect(res.status, "owner view must answer 200").toBe(200);
    return res.json<Question>();
  }

  test("updates the labels and correct marks of the options", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createChoiceQuestion(
      user.token,
      worksheet.id,
      "multiple_choice",
    );

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        user.token,
        {
          options: [
            { id: question.options[0].id, label: "Renamed 1", isCorrect: false },
            { id: question.options[1].id, label: "Renamed 2", isCorrect: true },
          ],
        },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Question>();
    // The option rows keep their identity and position.
    expect(body.options).toHaveLength(2);
    expect(body.options[0].id).toBe(question.options[0].id);
    expect(body.options[0].position).toBe(1);
    expect(body.options[0].label).toBe("Renamed 1");
    expect(body.options[0].isCorrect).toBe(false);
    expect(body.options[1].id).toBe(question.options[1].id);
    expect(body.options[1].position).toBe(2);
    expect(body.options[1].label).toBe("Renamed 2");
    expect(body.options[1].isCorrect).toBe(true);
    // The question row keeps its created_at.
    expect(body.createdAt).toBe(question.createdAt);

    // The owner view shows the new values after the update.
    const view = await getOwnerView(user.token, worksheet.id, question.id);
    expect(view.options[0].label).toBe("Renamed 1");
    expect(view.options[0].isCorrect).toBe(false);
    expect(view.options[1].label).toBe("Renamed 2");
    expect(view.options[1].isCorrect).toBe(true);
  });

  test("moves the correct mark to the other option of a single choice question", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createChoiceQuestion(
      user.token,
      worksheet.id,
      "single_choice",
    );

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        user.token,
        {
          options: [
            { id: question.options[0].id, label: "Option 1", isCorrect: false },
            { id: question.options[1].id, label: "Option 2", isCorrect: true },
          ],
        },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Question>();
    expect(body.options[0].isCorrect).toBe(false);
    expect(body.options[1].isCorrect).toBe(true);

    const view = await getOwnerView(user.token, worksheet.id, question.id);
    expect(view.options[0].isCorrect).toBe(false);
    expect(view.options[1].isCorrect).toBe(true);
  });

  test("rejects more than one correct option on a single choice question", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createChoiceQuestion(
      user.token,
      worksheet.id,
      "single_choice",
    );

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        user.token,
        {
          options: [
            { id: question.options[0].id, label: "Option 1", isCorrect: true },
            { id: question.options[1].id, label: "Option 2", isCorrect: true },
          ],
        },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(400);

    // A rejected update changes nothing.
    const view = await getOwnerView(user.token, worksheet.id, question.id);
    expect(view.options[0].label).toBe("Option 1");
    expect(view.options[0].isCorrect).toBe(true);
    expect(view.options[1].label).toBe("Option 2");
    expect(view.options[1].isCorrect).toBe(false);
  });

  test("rejects options without a correct option", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const single = await createChoiceQuestion(
      user.token,
      worksheet.id,
      "single_choice",
    );
    const multiple = await createChoiceQuestion(
      user.token,
      worksheet.id,
      "multiple_choice",
    );

    for (const [questionType, question] of [
      ["single_choice", single],
      ["multiple_choice", multiple],
    ] as const) {
      const res = await app.request(
        authRequest(
          `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
          "PATCH",
          user.token,
          {
            options: question.options.map((option) => ({
              id: option.id,
              label: option.label,
              isCorrect: false,
            })),
          },
        ),
        undefined,
        env,
      );
      expect(res.status, questionType).toBe(400);

      // A rejected update changes nothing.
      const view = await getOwnerView(user.token, worksheet.id, question.id);
      expect(view.options[0].isCorrect, questionType).toBe(true);
      expect(view.options[1].isCorrect, questionType).toBe(false);
    }
  });

  test("rejects unknown, missing, or duplicate option ids", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createChoiceQuestion(
      user.token,
      worksheet.id,
      "single_choice",
    );
    const [first, second] = question.options;

    const cases: Array<[string, unknown[]]> = [
      [
        "unknown option id",
        [
          { id: "no-such-option", label: "Option 1", isCorrect: true },
          { id: second.id, label: "Option 2", isCorrect: false },
        ],
      ],
      [
        "missing option id",
        [{ id: first.id, label: "Option 1", isCorrect: true }],
      ],
      [
        "duplicate option id",
        [
          { id: first.id, label: "Option 1", isCorrect: true },
          { id: first.id, label: "Option 2", isCorrect: false },
        ],
      ],
    ];

    for (const [reason, options] of cases) {
      const res = await app.request(
        authRequest(
          `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
          "PATCH",
          user.token,
          { options },
        ),
        undefined,
        env,
      );
      expect(res.status, reason).toBe(400);

      // A rejected update changes nothing.
      const view = await getOwnerView(user.token, worksheet.id, question.id);
      expect(view.options[0].label, reason).toBe("Option 1");
      expect(view.options[0].isCorrect, reason).toBe(true);
      expect(view.options[1].label, reason).toBe("Option 2");
      expect(view.options[1].isCorrect, reason).toBe(false);
    }
  });

  test("rejects an update with an empty option label", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createChoiceQuestion(
      user.token,
      worksheet.id,
      "single_choice",
    );

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        user.token,
        {
          options: [
            { id: question.options[0].id, label: "", isCorrect: true },
            {
              id: question.options[1].id,
              label: "Option 2",
              isCorrect: false,
            },
          ],
        },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
  });

  test("rejects options on a text question", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createQuestion(user.token, worksheet.id, 1);

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        user.token,
        {
          options: [
            { id: "some-option-id", label: "Not allowed", isCorrect: true },
          ],
        },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
  });

  test("rejects option updates from a user who does not own the worksheet", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const worksheet = await createWorksheet(alice.token, "Alice worksheet");
    const question = await createChoiceQuestion(
      alice.token,
      worksheet.id,
      "single_choice",
    );

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        bob.token,
        {
          options: [
            { id: question.options[0].id, label: "Bob label", isCorrect: true },
            {
              id: question.options[1].id,
              label: "Option 2",
              isCorrect: false,
            },
          ],
        },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(404);

    // A rejected update changes nothing.
    const view = await getOwnerView(alice.token, worksheet.id, question.id);
    expect(view.options[0].label).toBe("Option 1");
    expect(view.options[0].isCorrect).toBe(true);
    expect(view.options[1].label).toBe("Option 2");
    expect(view.options[1].isCorrect).toBe(false);
  });
});
