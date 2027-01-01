import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import { createDb } from "../src/db/db";
import { swapQuestionPositions } from "../src/db/question/mutate-question";
import app from "../src/index";

/**
 * Tests for the move question endpoint of issue #243.
 *
 * PATCH /api/v1/worksheets/{worksheetId}/questions/{id}/move swaps the
 * position of one active question with its adjacent active question.
 */

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

// Shape of one option in an owner view response.
type QuestionOption = {
  id: string;
  label: string;
  position: number;
  isCorrect?: boolean;
};

// Shape of one answer slot in an owner view response.
type AnswerSlot = {
  id: string;
  slotIndex: number;
  slotLabel: string | null;
  expectedAnswer?: string | null;
  answerFormat: string;
  fieldSize: string;
};

// Shape of one question in an owner view response.
type Question = {
  id: string;
  worksheetId: string;
  position: number;
  questionType: string;
  promptText: string | null;
  promptImageUrl: string | null;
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

// Sign up one user and return the bearer token and user id.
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
  expect(res.status, "POST /api/v1/worksheets must create the worksheet").toBe(
    201,
  );
  return res.json<{ id: string }>();
}

// Publish or unpublish one worksheet.
async function setPublished(
  token: string,
  worksheetId: string,
  isPublished: boolean,
) {
  const res = await app.request(
    authRequest(`/api/v1/worksheets/${worksheetId}`, "PATCH", token, {
      isPublished,
    }),
    undefined,
    env,
  );
  expect(res.status, "PATCH /api/v1/worksheets/{id} must set isPublished").toBe(
    200,
  );
}

// Create one short text question at the given position.
async function createShortTextQuestion(
  token: string,
  worksheetId: string,
  position: number,
) {
  const res = await app.request(
    authRequest(
      `/api/v1/worksheets/${worksheetId}/questions`,
      "POST",
      token,
      {
        position,
        questionType: "short_text",
        promptText: `Prompt ${position}`,
        answerSlots: [
          {
            slotIndex: 1,
            slotLabel: "Answer",
            expectedAnswer: `Expected ${position}`,
          },
        ],
      },
    ),
    undefined,
    env,
  );
  expect(
    res.status,
    "POST /api/v1/worksheets/{id}/questions must create the question",
  ).toBe(201);
  return res.json<Question>();
}

// Create one single choice question at the given position.
async function createChoiceQuestion(
  token: string,
  worksheetId: string,
  position: number,
) {
  const res = await app.request(
    authRequest(
      `/api/v1/worksheets/${worksheetId}/questions`,
      "POST",
      token,
      {
        position,
        questionType: "single_choice",
        promptText: `Choice ${position}`,
        options: [
          { label: "A", position: 1, isCorrect: false },
          { label: "B", position: 2, isCorrect: true },
        ],
      },
    ),
    undefined,
    env,
  );
  expect(
    res.status,
    "POST /api/v1/worksheets/{id}/questions must create the question",
  ).toBe(201);
  return res.json<Question>();
}

// List the active questions of one worksheet in position order.
async function listQuestions(token: string, worksheetId: string) {
  const res = await app.request(
    authRequest(`/api/v1/worksheets/${worksheetId}/questions`, "GET", token),
    undefined,
    env,
  );
  expect(res.status, "GET question list must answer 200").toBe(200);
  const body = await res.json<{ questions: Question[] }>();
  return body.questions;
}

// Build the move endpoint path for one question.
function movePath(worksheetId: string, questionId: string) {
  return `/api/v1/worksheets/${worksheetId}/questions/${questionId}/move`;
}

// Delete one worksheet or question with the given token.
async function deleteResource(token: string, path: string) {
  const res = await app.request(
    authRequest(path, "DELETE", token),
    undefined,
    env,
  );
  expect(res.status, `DELETE ${path} must answer 204`).toBe(204);
}

// Read the stored position of one question row.
async function questionPosition(id: string) {
  const row = await env.DB.prepare(
    "SELECT position FROM question WHERE id = ?",
  )
    .bind(id)
    .first<{ position: number }>();
  return row?.position;
}

describe("move question", () => {
  test("Move down swaps the question with the next active question", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Move down");
    const first = await createChoiceQuestion(user.token, worksheet.id, 1);
    const second = await createShortTextQuestion(user.token, worksheet.id, 2);
    const before = await listQuestions(user.token, worksheet.id);

    const res = await app.request(
      authRequest(
        movePath(worksheet.id, first.id),
        "PATCH",
        user.token,
        { direction: "down" },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const moved = await res.json<Question>();
    expect(moved.id).toBe(first.id);
    expect(moved.position).toBe(2);

    const after = await listQuestions(user.token, worksheet.id);
    expect(after.map((question) => question.id)).toEqual([
      second.id,
      first.id,
    ]);
    expect(after.map((question) => question.position)).toEqual([1, 2]);

    const firstBefore = before.find((question) => question.id === first.id)!;
    const secondBefore = before.find((question) => question.id === second.id)!;
    const firstAfter = after.find((question) => question.id === first.id)!;
    const secondAfter = after.find((question) => question.id === second.id)!;

    expect(firstAfter.options).toEqual(firstBefore.options);
    expect(firstAfter.promptText).toBe(firstBefore.promptText);
    expect(secondAfter.answerSlots).toEqual(secondBefore.answerSlots);
    expect(secondAfter.answerSlots[0].expectedAnswer).toBe("Expected 2");
    expect(secondAfter.promptText).toBe(secondBefore.promptText);
  });

  test("Move up swaps the question with the previous active question", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Move up");
    const first = await createShortTextQuestion(user.token, worksheet.id, 1);
    const second = await createShortTextQuestion(user.token, worksheet.id, 2);

    const res = await app.request(
      authRequest(
        movePath(worksheet.id, second.id),
        "PATCH",
        user.token,
        { direction: "up" },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const moved = await res.json<Question>();
    expect(moved.id).toBe(second.id);
    expect(moved.position).toBe(1);

    const after = await listQuestions(user.token, worksheet.id);
    expect(after.map((question) => question.id)).toEqual([
      second.id,
      first.id,
    ]);
    expect(after.map((question) => question.position)).toEqual([1, 2]);
  });

  test("Returns the moved question in the owner view with its new position", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Owner view");
    const first = await createChoiceQuestion(user.token, worksheet.id, 1);
    await createShortTextQuestion(user.token, worksheet.id, 2);
    const before = await listQuestions(user.token, worksheet.id);
    const firstBefore = before.find((question) => question.id === first.id)!;

    const res = await app.request(
      authRequest(
        movePath(worksheet.id, first.id),
        "PATCH",
        user.token,
        { direction: "down" },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Question>();
    expect(body.id).toBe(first.id);
    expect(body.worksheetId).toBe(worksheet.id);
    expect(body.position).toBe(2);
    expect(body.questionType).toBe("single_choice");
    expect(body.promptText).toBe("Choice 1");
    expect(body.options).toEqual(firstBefore.options);
    expect(body.options.map((option) => option.isCorrect)).toEqual([
      false,
      true,
    ]);
    expect(body.answerSlots).toEqual([]);
    expect(body).not.toHaveProperty("deletedAt");
  });

  test("Move up on the first question answers 400 and changes no row", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Top boundary");
    const first = await createShortTextQuestion(user.token, worksheet.id, 1);
    await createShortTextQuestion(user.token, worksheet.id, 2);
    await createShortTextQuestion(user.token, worksheet.id, 3);
    const before = await listQuestions(user.token, worksheet.id);

    const res = await app.request(
      authRequest(
        movePath(worksheet.id, first.id),
        "PATCH",
        user.token,
        { direction: "up" },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Question is already at the top",
    });
    expect(await listQuestions(user.token, worksheet.id)).toEqual(before);
  });

  test("Move down on the last question answers 400 and changes no row", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Bottom boundary");
    await createShortTextQuestion(user.token, worksheet.id, 1);
    await createShortTextQuestion(user.token, worksheet.id, 2);
    const last = await createShortTextQuestion(user.token, worksheet.id, 3);
    const before = await listQuestions(user.token, worksheet.id);

    const res = await app.request(
      authRequest(
        movePath(worksheet.id, last.id),
        "PATCH",
        user.token,
        { direction: "down" },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Question is already at the bottom",
    });
    expect(await listQuestions(user.token, worksheet.id)).toEqual(before);
  });

  test("A single-question worksheet answers 400 for both directions", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Single question");
    const only = await createShortTextQuestion(user.token, worksheet.id, 1);
    const before = await listQuestions(user.token, worksheet.id);

    const up = await app.request(
      authRequest(
        movePath(worksheet.id, only.id),
        "PATCH",
        user.token,
        { direction: "up" },
      ),
      undefined,
      env,
    );
    expect(up.status).toBe(400);
    expect(await up.json()).toEqual({
      error: "Question is already at the top",
    });

    const down = await app.request(
      authRequest(
        movePath(worksheet.id, only.id),
        "PATCH",
        user.token,
        { direction: "down" },
      ),
      undefined,
      env,
    );
    expect(down.status).toBe(400);
    expect(await down.json()).toEqual({
      error: "Question is already at the bottom",
    });

    expect(await listQuestions(user.token, worksheet.id)).toEqual(before);
  });

  test("A published worksheet answers 400 and changes no row", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Published");
    const first = await createShortTextQuestion(user.token, worksheet.id, 1);
    await createShortTextQuestion(user.token, worksheet.id, 2);
    await setPublished(user.token, worksheet.id, true);
    const before = await listQuestions(user.token, worksheet.id);

    const res = await app.request(
      authRequest(
        movePath(worksheet.id, first.id),
        "PATCH",
        user.token,
        { direction: "down" },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "The worksheet is published and its questions cannot change",
    });
    expect(await listQuestions(user.token, worksheet.id)).toEqual(before);
  });

  test("Unknown, soft-deleted, or foreign worksheets and questions answer 404", async () => {
    const owner = await signUp();
    const other = await signUp();

    const deletedSheet = await createWorksheet(owner.token, "Deleted sheet");
    const deletedSheetQ1 = await createShortTextQuestion(
      owner.token,
      deletedSheet.id,
      1,
    );
    await createShortTextQuestion(owner.token, deletedSheet.id, 2);
    await deleteResource(
      owner.token,
      `/api/v1/worksheets/${deletedSheet.id}`,
    );

    const foreignSheet = await createWorksheet(other.token, "Foreign sheet");
    const foreignSheetQ1 = await createShortTextQuestion(
      other.token,
      foreignSheet.id,
      1,
    );
    await createShortTextQuestion(other.token, foreignSheet.id, 2);

    const sheet = await createWorksheet(owner.token, "Owner sheet");
    await createShortTextQuestion(owner.token, sheet.id, 1);
    await createShortTextQuestion(owner.token, sheet.id, 2);
    const deletedQuestion = await createShortTextQuestion(
      owner.token,
      sheet.id,
      3,
    );
    await deleteResource(
      owner.token,
      `/api/v1/worksheets/${sheet.id}/questions/${deletedQuestion.id}`,
    );

    const otherSheet = await createWorksheet(owner.token, "Other sheet");
    const otherSheetQuestion = await createShortTextQuestion(
      owner.token,
      otherSheet.id,
      1,
    );
    await createShortTextQuestion(owner.token, otherSheet.id, 2);

    const cases = [
      {
        label: "unknown worksheet",
        worksheetId: "no-such-worksheet",
        questionId: "no-such-question",
        error: "Worksheet not found",
      },
      {
        label: "soft-deleted worksheet",
        worksheetId: deletedSheet.id,
        questionId: deletedSheetQ1.id,
        error: "Worksheet not found",
      },
      {
        label: "foreign worksheet",
        worksheetId: foreignSheet.id,
        questionId: foreignSheetQ1.id,
        error: "Worksheet not found",
      },
      {
        label: "unknown question",
        worksheetId: sheet.id,
        questionId: "no-such-question",
        error: "Question not found",
      },
      {
        label: "soft-deleted question",
        worksheetId: sheet.id,
        questionId: deletedQuestion.id,
        error: "Question not found",
      },
      {
        label: "question of another worksheet",
        worksheetId: sheet.id,
        questionId: otherSheetQuestion.id,
        error: "Question not found",
      },
      {
        label: "foreign question",
        worksheetId: sheet.id,
        questionId: foreignSheetQ1.id,
        error: "Question not found",
      },
    ];

    for (const testCase of cases) {
      const res = await app.request(
        authRequest(
          movePath(testCase.worksheetId, testCase.questionId),
          "PATCH",
          owner.token,
          { direction: "down" },
        ),
        undefined,
        env,
      );
      expect(res.status, testCase.label).toBe(404);
      expect(
        res.headers.get("content-type") ?? "",
        testCase.label,
      ).toContain("application/json");
      expect(await res.json(), testCase.label).toEqual({
        error: testCase.error,
      });
    }
  });

  test("No session answers 401", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "No session");
    const question = await createShortTextQuestion(
      user.token,
      worksheet.id,
      1,
    );
    const path = movePath(worksheet.id, question.id);

    // Confirm the route exists before we check the session gate.
    const control = await app.request(
      authRequest(path, "PATCH", user.token, { direction: "sideways" }),
      undefined,
      env,
    );
    expect(control.status).toBe(400);

    const res = await app.request(
      jsonRequest(path, "PATCH", { direction: "down" }),
      undefined,
      env,
    );

    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  test("A missing or invalid direction answers 400", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Invalid direction");
    const first = await createShortTextQuestion(user.token, worksheet.id, 1);
    await createShortTextQuestion(user.token, worksheet.id, 2);
    const before = await listQuestions(user.token, worksheet.id);
    const path = movePath(worksheet.id, first.id);

    const bodies = [
      {},
      { direction: "left" },
      { direction: "UP" },
      { direction: "" },
    ];

    for (const body of bodies) {
      const res = await app.request(
        authRequest(path, "PATCH", user.token, body),
        undefined,
        env,
      );
      expect(res.status, JSON.stringify(body)).toBe(400);
    }

    expect(await listQuestions(user.token, worksheet.id)).toEqual(before);
  });

  test("Questions with position gaps swap their exact stored positions", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Position gaps");
    const first = await createShortTextQuestion(user.token, worksheet.id, 1);
    const second = await createShortTextQuestion(user.token, worksheet.id, 5);
    const third = await createShortTextQuestion(user.token, worksheet.id, 10);
    const before = await listQuestions(user.token, worksheet.id);

    const res = await app.request(
      authRequest(
        movePath(worksheet.id, first.id),
        "PATCH",
        user.token,
        { direction: "down" },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const moved = await res.json<Question>();
    expect(moved.id).toBe(first.id);
    expect(moved.position).toBe(5);

    const after = await listQuestions(user.token, worksheet.id);
    expect(after.map((question) => question.id)).toEqual([
      second.id,
      first.id,
      third.id,
    ]);
    expect(after.map((question) => question.position)).toEqual([1, 5, 10]);
    expect(after.find((question) => question.id === third.id)).toEqual(
      before.find((question) => question.id === third.id),
    );
  });

  test("A soft-deleted question between two active questions is not adjacent", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Soft delete gap");
    const first = await createShortTextQuestion(user.token, worksheet.id, 1);
    const middle = await createShortTextQuestion(user.token, worksheet.id, 2);
    const last = await createShortTextQuestion(user.token, worksheet.id, 3);
    await deleteResource(
      user.token,
      `/api/v1/worksheets/${worksheet.id}/questions/${middle.id}`,
    );

    const res = await app.request(
      authRequest(
        movePath(worksheet.id, first.id),
        "PATCH",
        user.token,
        { direction: "down" },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const moved = await res.json<Question>();
    expect(moved.id).toBe(first.id);
    expect(moved.position).toBe(3);

    const after = await listQuestions(user.token, worksheet.id);
    expect(after.map((question) => question.id)).toEqual([last.id, first.id]);
    expect(after.map((question) => question.position)).toEqual([1, 3]);

    const deletedRow = await env.DB.prepare(
      "SELECT position, deleted_at FROM question WHERE id = ?",
    )
      .bind(middle.id)
      .first<{ position: number; deleted_at: number | null }>();
    expect(deletedRow?.position).toBe(2);
    expect(deletedRow?.deleted_at).not.toBeNull();
  });

  test("No active question holds the temporary position after a move", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Temporary position");
    await createShortTextQuestion(user.token, worksheet.id, 1);
    const second = await createShortTextQuestion(user.token, worksheet.id, 2);
    await createShortTextQuestion(user.token, worksheet.id, 3);

    const res = await app.request(
      authRequest(
        movePath(worksheet.id, second.id),
        "PATCH",
        user.token,
        { direction: "down" },
      ),
      undefined,
      env,
    );
    expect(res.status).toBe(200);

    const { results } = await env.DB.prepare(
      "SELECT position FROM question " +
        "WHERE worksheet_id = ? AND deleted_at IS NULL ORDER BY position",
    )
      .bind(worksheet.id)
      .all<{ position: number }>();
    expect(results.map((row) => row.position)).toEqual([1, 2, 3]);
    expect(results.map((row) => row.position)).not.toContain(4);
  });

  test("A concurrent soft delete of the target changes no row", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Delete target");
    const first = await createShortTextQuestion(user.token, worksheet.id, 1);
    const second = await createShortTextQuestion(user.token, worksheet.id, 2);
    await deleteResource(
      user.token,
      `/api/v1/worksheets/${worksheet.id}/questions/${first.id}`,
    );

    const updated = await swapQuestionPositions(createDb(env.DB), {
      worksheetId: worksheet.id,
      targetId: first.id,
      targetPosition: 1,
      adjacentId: second.id,
      adjacentPosition: 2,
      temporaryPosition: 3,
    });

    expect(updated).toBeUndefined();
    expect(await questionPosition(first.id)).toBe(1);
    expect(await questionPosition(second.id)).toBe(2);
  });

  test("A concurrent soft delete of the adjacent question changes no row", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Delete adjacent");
    const first = await createShortTextQuestion(user.token, worksheet.id, 1);
    const second = await createShortTextQuestion(user.token, worksheet.id, 2);
    await deleteResource(
      user.token,
      `/api/v1/worksheets/${worksheet.id}/questions/${second.id}`,
    );

    const updated = await swapQuestionPositions(createDb(env.DB), {
      worksheetId: worksheet.id,
      targetId: first.id,
      targetPosition: 1,
      adjacentId: second.id,
      adjacentPosition: 2,
      temporaryPosition: 3,
    });

    expect(updated).toBeUndefined();
    expect(await questionPosition(first.id)).toBe(1);
    expect(await questionPosition(second.id)).toBe(2);
  });

  test("A concurrent position change changes no row", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Position race");
    const first = await createShortTextQuestion(user.token, worksheet.id, 1);
    const second = await createShortTextQuestion(user.token, worksheet.id, 2);
    await env.DB.prepare("UPDATE question SET position = 5 WHERE id = ?")
      .bind(second.id)
      .run();

    const updated = await swapQuestionPositions(createDb(env.DB), {
      worksheetId: worksheet.id,
      targetId: first.id,
      targetPosition: 1,
      adjacentId: second.id,
      adjacentPosition: 2,
      temporaryPosition: 6,
    });

    expect(updated).toBeUndefined();
    expect(await questionPosition(first.id)).toBe(1);
    expect(await questionPosition(second.id)).toBe(5);
  });

  test("The OpenAPI document includes the move question path", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);

    const spec = await res.json<{
      paths: Record<string, Record<string, unknown>>;
    }>();
    const path =
      spec.paths["/api/v1/worksheets/{worksheetId}/questions/{id}/move"];
    expect(path).toBeDefined();
    expect(Object.keys(path)).toEqual(["patch"]);
  });
});
