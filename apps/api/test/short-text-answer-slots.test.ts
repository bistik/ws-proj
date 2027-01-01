import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

/**
 * Tests for the answer slot count rule of text questions.
 * A short_text question has exactly one answer slot. A multi_text
 * question keeps one or more answer slots.
 */

const ORIGIN = "http://localhost:3000";
const BASE_URL = "http://localhost:8787";
const SHORT_TEXT_SLOT_MESSAGE =
  "short_text questions require exactly one answer slot.";

type AnswerSlot = {
  id: string;
  slotIndex: number;
  slotLabel: string | null;
  expectedAnswer?: string | null;
};

type Question = {
  id: string;
  worksheetId: string;
  questionType: string;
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

// Sign up a user and return the bearer token.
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
  await env.DB.prepare("UPDATE user SET role = ?, email_verified = 1 WHERE id = ?")
    .bind("teacher", body.user.id)
    .run();
  return body.token;
}

// Create one worksheet for the given user.
async function createWorksheet(token: string) {
  const res = await app.request(
    authRequest("/api/v1/worksheets", "POST", token, {
      title: "My worksheet",
    }),
    undefined,
    env,
  );
  expect(res.status, "POST worksheets must create").toBe(201);
  return res.json<{ id: string }>();
}

// Send a create question request and return the response.
function createQuestionRequest(
  token: string,
  worksheetId: string,
  body: unknown,
) {
  return app.request(
    authRequest(
      `/api/v1/worksheets/${worksheetId}/questions`,
      "POST",
      token,
      body,
    ),
    undefined,
    env,
  );
}

// Send an update answer slots request and return the response.
function updateSlotsRequest(
  token: string,
  worksheetId: string,
  questionId: string,
  answerSlots: unknown[],
) {
  return app.request(
    authRequest(
      `/api/v1/worksheets/${worksheetId}/questions/${questionId}`,
      "PATCH",
      token,
      { answerSlots },
    ),
    undefined,
    env,
  );
}

// Insert one legacy short_text question with two active answer slots.
async function insertTwoSlotShortText(worksheetId: string) {
  const questionId = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO question (id, worksheet_id, position, question_type, " +
      "prompt_text) VALUES (?, ?, 1, 'short_text', 'Legacy')",
  )
    .bind(questionId, worksheetId)
    .run();

  const slots = [
    { index: 1, label: "First", answer: "A" },
    { index: 2, label: "Second", answer: "B" },
  ];
  for (const slot of slots) {
    await env.DB.prepare(
      "INSERT INTO question_answer_slot (id, question_id, slot_index, " +
        "slot_label, expected_answer, answer_format, field_size) " +
        "VALUES (?, ?, ?, ?, ?, 'text', 'medium')",
    )
      .bind(
        crypto.randomUUID(),
        questionId,
        slot.index,
        slot.label,
        slot.answer,
      )
      .run();
  }
  return questionId;
}

describe("short_text answer slots", () => {
  test("rejects creating a short_text question with zero answer slots", async () => {
    const token = await signUp();
    const worksheet = await createWorksheet(token);

    const res = await createQuestionRequest(token, worksheet.id, {
      position: 1,
      questionType: "short_text",
      promptText: "What is 2 + 2?",
      answerSlots: [],
    });

    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toContain(
      SHORT_TEXT_SLOT_MESSAGE,
    );
  });

  test("rejects creating a short_text question with two answer slots", async () => {
    const token = await signUp();
    const worksheet = await createWorksheet(token);

    const res = await createQuestionRequest(token, worksheet.id, {
      position: 1,
      questionType: "short_text",
      promptText: "What is 2 + 2?",
      answerSlots: [
        { slotIndex: 1, slotLabel: "First", expectedAnswer: "4" },
        { slotIndex: 2, slotLabel: "Second", expectedAnswer: "four" },
      ],
    });

    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).toContain(
      SHORT_TEXT_SLOT_MESSAGE,
    );
  });

  test("creates a short_text question with one answer slot", async () => {
    const token = await signUp();
    const worksheet = await createWorksheet(token);

    const res = await createQuestionRequest(token, worksheet.id, {
      position: 1,
      questionType: "short_text",
      promptText: "What is 2 + 2?",
      answerSlots: [{ slotIndex: 1, slotLabel: "Answer", expectedAnswer: "4" }],
    });

    expect(res.status).toBe(201);
    const body = await res.json<Question>();
    expect(body.answerSlots).toHaveLength(1);
    expect(body.answerSlots[0].slotIndex).toBe(1);
    expect(body.answerSlots[0].expectedAnswer).toBe("4");
  });

  test("creates a multi_text question with more than one answer slot", async () => {
    const token = await signUp();
    const worksheet = await createWorksheet(token);

    const res = await createQuestionRequest(token, worksheet.id, {
      position: 1,
      questionType: "multi_text",
      promptText: "Fill the gaps",
      answerSlots: [
        { slotIndex: 1, slotLabel: "First", expectedAnswer: "A" },
        { slotIndex: 2, slotLabel: "Second", expectedAnswer: "B" },
      ],
    });

    expect(res.status).toBe(201);
    const body = await res.json<Question>();
    expect(body.answerSlots).toHaveLength(2);
  });

  test("rejects updating a short_text question with two answer slots", async () => {
    const token = await signUp();
    const worksheet = await createWorksheet(token);
    const questionId = await insertTwoSlotShortText(worksheet.id);

    const res = await updateSlotsRequest(token, worksheet.id, questionId, [
      { slotIndex: 1, slotLabel: "First", expectedAnswer: "A" },
      { slotIndex: 2, slotLabel: "Second", expectedAnswer: "B" },
    ]);

    expect(res.status).toBe(400);
  });

  test("updates a short_text question with one answer slot", async () => {
    const token = await signUp();
    const worksheet = await createWorksheet(token);
    const createRes = await createQuestionRequest(token, worksheet.id, {
      position: 1,
      questionType: "short_text",
      promptText: "What is 2 + 2?",
      answerSlots: [{ slotIndex: 1, slotLabel: "Answer", expectedAnswer: "4" }],
    });
    expect(createRes.status).toBe(201);
    const question = await createRes.json<Question>();

    const res = await updateSlotsRequest(token, worksheet.id, question.id, [
      { slotIndex: 1, slotLabel: "Answer", expectedAnswer: "four" },
    ]);

    expect(res.status).toBe(200);
    const body = await res.json<Question>();
    expect(body.answerSlots).toHaveLength(1);
    expect(body.answerSlots[0].expectedAnswer).toBe("four");
  });

  test("updates a multi_text question with its active answer slots", async () => {
    const token = await signUp();
    const worksheet = await createWorksheet(token);
    const createRes = await createQuestionRequest(token, worksheet.id, {
      position: 1,
      questionType: "multi_text",
      promptText: "Fill the gaps",
      answerSlots: [
        { slotIndex: 1, slotLabel: "First", expectedAnswer: "A" },
        { slotIndex: 2, slotLabel: "Second", expectedAnswer: "B" },
      ],
    });
    expect(createRes.status).toBe(201);
    const question = await createRes.json<Question>();

    const res = await updateSlotsRequest(token, worksheet.id, question.id, [
      { slotIndex: 1, slotLabel: "First", expectedAnswer: "C" },
      { slotIndex: 2, slotLabel: "Second", expectedAnswer: "D" },
    ]);

    expect(res.status).toBe(200);
    const body = await res.json<Question>();
    expect(body.answerSlots.map((slot) => slot.expectedAnswer)).toEqual([
      "C",
      "D",
    ]);
  });
});
