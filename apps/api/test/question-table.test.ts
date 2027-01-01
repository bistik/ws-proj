import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

/**
 * Tests for the questions table rename of issue #122.
 * The rename must keep the API behavior, the unique index, and the
 * position conflict handling intact.
 */

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

// Fields of a question response used by these tests.
type Question = {
  id: string;
  position: number;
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

// Sign up a new user. Return the bearer token.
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
  return { token: body.token };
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

// Create one short text question at the given position.
async function createQuestion(
  token: string,
  worksheetId: string,
  position: number,
) {
  const res = await app.request(
    authRequest(`/api/v1/worksheets/${worksheetId}/questions`, "POST", token, {
      position,
      questionType: "short_text",
      promptText: `Prompt ${position}`,
      answerSlots: [{ slotIndex: 1, slotLabel: "Answer" }],
    }),
    undefined,
    env,
  );
  expect(res.status, "the question must be created").toBe(201);
  return res.json<Question>();
}

describe("questions table rename", () => {
  test("stores API-created questions in the question table", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    const question = await createQuestion(user.token, worksheet.id, 1);

    const row = await env.DB.prepare(
      "SELECT id, worksheet_id, position FROM question WHERE id = ?",
    )
      .bind(question.id)
      .first<{ id: string; worksheet_id: string; position: number }>();

    expect(row?.id).toBe(question.id);
    expect(row?.worksheet_id).toBe(worksheet.id);
    expect(row?.position).toBe(1);
  });

  test("removes the old questions table", async () => {
    const row = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
    )
      .bind("questions")
      .first<{ name: string }>();

    expect(row).toBeNull();
  });
});

/**
 * Position conflict guards of the rename.
 * The rename changes the D1 error text from questions.position to
 * question.position. These tests guard the error match.
 */
describe("position conflict guards", () => {
  test("answers 400 when an explicit create position is taken", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");
    await createQuestion(user.token, worksheet.id, 1);

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions`,
        "POST",
        user.token,
        {
          position: 1,
          questionType: "short_text",
          promptText: "Duplicate position",
          answerSlots: [{ slotIndex: 1, slotLabel: "Answer" }],
        },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Position already in use" });
  });

  test("assigns unique positions to two concurrent creates without a position", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");

    // Both creates read the same max of the empty worksheet. The loser
    // of the position race retries with the next free position. The
    // retry loop allows three attempts, so two-way contention is the
    // largest safe concurrency.
    const responses = await Promise.all(
      [1, 2].map((index) =>
        app.request(
          authRequest(
            `/api/v1/worksheets/${worksheet.id}/questions`,
            "POST",
            user.token,
            {
              questionType: "short_text",
              promptText: `Concurrent ${index}`,
              answerSlots: [{ slotIndex: 1, slotLabel: "Answer" }],
            },
          ),
          undefined,
          env,
        ),
      ),
    );

    for (const [index, res] of responses.entries()) {
      expect(res.status, `create ${index} must succeed`).toBe(201);
    }
    const bodies = await Promise.all(
      responses.map((res) => res.json<Question>()),
    );
    expect(new Set(bodies.map((body) => body.position))).toEqual(
      new Set([1, 2]),
    );
  });
});
