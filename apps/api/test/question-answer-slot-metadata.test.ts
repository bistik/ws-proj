import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

/**
 * Tests for answer slot metadata on question and progress responses.
 * Each text answer slot has an answerFormat and a fieldSize.
 */

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

type AnswerFormat = "text" | "number";
type FieldSize = "small" | "medium" | "large";

type AnswerSlot = {
  id: string;
  slotIndex: number;
  slotLabel: string | null;
  expectedAnswer?: string | null;
  answerFormat: AnswerFormat;
  fieldSize: FieldSize;
};

type Question = {
  id: string;
  worksheetId: string;
  position: number;
  questionType: string;
  promptText: string | null;
  promptImageUrl: string | null;
  options: unknown[];
  answerSlots: AnswerSlot[];
};

type Progress = {
  worksheetId: string;
  questions: Array<{
    id: string;
    answerSlots: Array<{
      id: string;
      slotIndex: number;
      slotLabel: string | null;
      answerFormat: AnswerFormat;
      fieldSize: FieldSize;
    }>;
  }>;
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
  return { token: body.token, userId: body.user.id };
}

// Create one worksheet for the given user.
async function createWorksheet(token: string, title: string) {
  const res = await app.request(
    authRequest("/api/v1/worksheets", "POST", token, { title }),
    undefined,
    env,
  );
  expect(res.status, "POST worksheets must create").toBe(201);
  return res.json<{ id: string }>();
}

// Create one multi text question and return the response body.
async function createQuestion(
  token: string,
  worksheetId: string,
  answerSlots: unknown[],
) {
  const res = await app.request(
    authRequest(
      `/api/v1/worksheets/${worksheetId}/questions`,
      "POST",
      token,
      {
        position: 1,
        questionType: "multi_text",
        promptText: "Fill the gaps",
        answerSlots,
      },
    ),
    undefined,
    env,
  );
  expect(res.status, "POST questions must create").toBe(201);
  return res.json<Question>();
}

// Update the answer slots of one question and return the response body.
async function updateSlots(
  token: string,
  worksheetId: string,
  questionId: string,
  answerSlots: unknown[],
) {
  const res = await app.request(
    authRequest(
      `/api/v1/worksheets/${worksheetId}/questions/${questionId}`,
      "PATCH",
      token,
      { answerSlots },
    ),
    undefined,
    env,
  );
  expect(res.status, "PATCH question must update").toBe(200);
  return res.json<Question>();
}

// Return one question in the owner view.
async function getQuestion(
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
  expect(res.status, "GET question must answer 200").toBe(200);
  return res.json<Question>();
}

// Return the learner progress view of one worksheet.
async function getProgress(token: string, worksheetId: string) {
  const res = await app.request(
    authRequest(
      `/api/v1/worksheets/${worksheetId}/progress`,
      "GET",
      token,
    ),
    undefined,
    env,
  );
  expect(res.status, "GET progress must answer 200").toBe(200);
  return res.json<Progress>();
}

describe("answer slot metadata", () => {
  test("defaults answerFormat to text on create", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createQuestion(user.token, worksheet.id, [
      { slotIndex: 1, slotLabel: "First", expectedAnswer: "A" },
      { slotIndex: 2, slotLabel: "Second", expectedAnswer: "B" },
    ]);

    expect(question.answerSlots.map((slot) => slot.answerFormat)).toEqual([
      "text",
      "text",
    ]);
  });

  test("accepts number and text answerFormat per slot on create", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createQuestion(user.token, worksheet.id, [
      { slotIndex: 1, slotLabel: "Number", answerFormat: "number" },
      { slotIndex: 2, slotLabel: "Text", answerFormat: "text" },
    ]);

    expect(question.answerSlots.map((slot) => slot.answerFormat)).toEqual([
      "number",
      "text",
    ]);
  });

  test("changes answerFormat on update", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createQuestion(user.token, worksheet.id, [
      { slotIndex: 1, slotLabel: "First", answerFormat: "text" },
      { slotIndex: 2, slotLabel: "Second", answerFormat: "number" },
    ]);

    const updated = await updateSlots(
      user.token,
      worksheet.id,
      question.id,
      [
        { slotIndex: 1, slotLabel: "First", answerFormat: "number" },
        { slotIndex: 2, slotLabel: "Second", answerFormat: "text" },
      ],
    );

    expect(updated.answerSlots.map((slot) => slot.answerFormat)).toEqual([
      "number",
      "text",
    ]);
  });

  test("keeps the current answerFormat when the field is omitted on update", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createQuestion(user.token, worksheet.id, [
      { slotIndex: 1, slotLabel: "First", answerFormat: "number" },
      { slotIndex: 2, slotLabel: "Second", answerFormat: "text" },
    ]);

    const updated = await updateSlots(
      user.token,
      worksheet.id,
      question.id,
      [
        { slotIndex: 1, slotLabel: "New first" },
        { slotIndex: 2, slotLabel: "New second" },
      ],
    );

    expect(updated.answerSlots.map((slot) => slot.answerFormat)).toEqual([
      "number",
      "text",
    ]);
  });

  test("defaults fieldSize to medium on create", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createQuestion(user.token, worksheet.id, [
      { slotIndex: 1, slotLabel: "First", expectedAnswer: "A" },
      { slotIndex: 2, slotLabel: "Second", expectedAnswer: "B" },
    ]);

    expect(question.answerSlots.map((slot) => slot.fieldSize)).toEqual([
      "medium",
      "medium",
    ]);
  });

  test("accepts each fieldSize per slot on create", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createQuestion(user.token, worksheet.id, [
      { slotIndex: 1, slotLabel: "Small", fieldSize: "small" },
      { slotIndex: 2, slotLabel: "Medium", fieldSize: "medium" },
      { slotIndex: 3, slotLabel: "Large", fieldSize: "large" },
    ]);

    expect(question.answerSlots.map((slot) => slot.fieldSize)).toEqual([
      "small",
      "medium",
      "large",
    ]);
  });

  test("changes fieldSize on update", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createQuestion(user.token, worksheet.id, [
      { slotIndex: 1, slotLabel: "First", fieldSize: "small" },
      { slotIndex: 2, slotLabel: "Second", fieldSize: "medium" },
    ]);

    const updated = await updateSlots(
      user.token,
      worksheet.id,
      question.id,
      [
        { slotIndex: 1, slotLabel: "First", fieldSize: "large" },
        { slotIndex: 2, slotLabel: "Second", fieldSize: "small" },
      ],
    );

    expect(updated.answerSlots.map((slot) => slot.fieldSize)).toEqual([
      "large",
      "small",
    ]);
  });

  test("keeps the current fieldSize when the field is omitted on update", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createQuestion(user.token, worksheet.id, [
      { slotIndex: 1, slotLabel: "First", fieldSize: "small" },
      { slotIndex: 2, slotLabel: "Second", fieldSize: "large" },
    ]);

    const updated = await updateSlots(
      user.token,
      worksheet.id,
      question.id,
      [
        { slotIndex: 1, slotLabel: "New first" },
        { slotIndex: 2, slotLabel: "New second" },
      ],
    );

    expect(updated.answerSlots.map((slot) => slot.fieldSize)).toEqual([
      "small",
      "large",
    ]);
  });

  test("includes both fields in owner and student question responses", async () => {
    const owner = await signUp();
    const student = await signUp();
    const worksheet = await createWorksheet(owner.token, "My worksheet");
    const question = await createQuestion(owner.token, worksheet.id, [
      {
        slotIndex: 1,
        slotLabel: "Number",
        answerFormat: "number",
        fieldSize: "large",
      },
      {
        slotIndex: 2,
        slotLabel: "Text",
        answerFormat: "text",
        fieldSize: "small",
      },
    ]);

    const ownerItem = await getQuestion(
      owner.token,
      worksheet.id,
      question.id,
    );
    expect(
      ownerItem.answerSlots.map((slot) => ({
        answerFormat: slot.answerFormat,
        fieldSize: slot.fieldSize,
      })),
    ).toEqual([
      { answerFormat: "number", fieldSize: "large" },
      { answerFormat: "text", fieldSize: "small" },
    ]);

    const studentItem = await getQuestion(
      student.token,
      worksheet.id,
      question.id,
    );
    expect(
      studentItem.answerSlots.map((slot) => ({
        answerFormat: slot.answerFormat,
        fieldSize: slot.fieldSize,
      })),
    ).toEqual([
      { answerFormat: "number", fieldSize: "large" },
      { answerFormat: "text", fieldSize: "small" },
    ]);

    for (const token of [owner.token, student.token]) {
      const res = await app.request(
        authRequest(
          `/api/v1/worksheets/${worksheet.id}/questions`,
          "GET",
          token,
        ),
        undefined,
        env,
      );
      expect(res.status, "GET questions must answer 200").toBe(200);
      const list = await res.json<{ questions: Question[] }>();
      expect(
        list.questions[0].answerSlots.map((slot) => ({
          answerFormat: slot.answerFormat,
          fieldSize: slot.fieldSize,
        })),
      ).toEqual([
        { answerFormat: "number", fieldSize: "large" },
        { answerFormat: "text", fieldSize: "small" },
      ]);
    }
  });

  test("includes both fields for each slot in learner progress", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "My worksheet");
    const question = await createQuestion(owner.token, worksheet.id, [
      {
        slotIndex: 1,
        slotLabel: "Number",
        answerFormat: "number",
        fieldSize: "large",
      },
      {
        slotIndex: 2,
        slotLabel: "Text",
        answerFormat: "text",
        fieldSize: "small",
      },
    ]);

    const progress = await getProgress(learner.token, worksheet.id);
    const view = progress.questions.find((item) => item.id === question.id);
    expect(view, "progress must include the question").toBeTruthy();
    expect(
      view?.answerSlots.map((slot) => ({
        slotIndex: slot.slotIndex,
        answerFormat: slot.answerFormat,
        fieldSize: slot.fieldSize,
      })),
    ).toEqual([
      { slotIndex: 1, answerFormat: "number", fieldSize: "large" },
      { slotIndex: 2, answerFormat: "text", fieldSize: "small" },
    ]);
  });

  test("rejects invalid answerFormat or fieldSize with 400", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createQuestion(user.token, worksheet.id, [
      { slotIndex: 1, slotLabel: "Answer" },
    ]);

    const createCases = [
      { slotIndex: 1, answerFormat: "decimal" },
      { slotIndex: 1, fieldSize: "huge" },
    ];
    for (const slot of createCases) {
      const res = await app.request(
        authRequest(
          `/api/v1/worksheets/${worksheet.id}/questions`,
          "POST",
          user.token,
          {
            questionType: "short_text",
            answerSlots: [slot],
          },
        ),
        undefined,
        env,
      );
      expect(res.status, JSON.stringify(slot)).toBe(400);
    }

    const updateCases = [
      { slotIndex: 1, answerFormat: "decimal" },
      { slotIndex: 1, fieldSize: "huge" },
    ];
    for (const slot of updateCases) {
      const res = await app.request(
        authRequest(
          `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
          "PATCH",
          user.token,
          { answerSlots: [slot] },
        ),
        undefined,
        env,
      );
      expect(res.status, JSON.stringify(slot)).toBe(400);
    }
  });
});
