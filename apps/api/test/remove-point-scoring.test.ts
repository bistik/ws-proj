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

type QuestionJson = {
  id: string;
  worksheetId: string;
  answerSlots: Array<{ id: string; slotIndex: number }>;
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

// Sign up a user. Return the bearer token.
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
  return { token: body.token };
}

// Create one worksheet for the given user.
async function createWorksheet(token: string, title: string) {
  const res = await app.request(
    authRequest("/api/v1/worksheets", "POST", token, { title }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/worksheets must create").toBe(201);
  return res.json<{ id: string }>();
}

// Create one short text question.
async function createQuestion(token: string, worksheetId: string) {
  const res = await app.request(
    authRequest(
      `/api/v1/worksheets/${worksheetId}/questions`,
      "POST",
      token,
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

  test("omits the points field from listed, viewed, and answered questions", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "No points worksheet");
    const question = await createQuestion(owner.token, worksheet.id);

    const listRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions`,
        "GET",
        owner.token,
      ),
      undefined,
      env,
    );
    expect(listRes.status).toBe(200);
    const list = await listRes.json<{ questions: QuestionJson[] }>();
    expect(list.questions[0]).not.toHaveProperty("points");

    const viewRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "GET",
        owner.token,
      ),
      undefined,
      env,
    );
    expect(viewRes.status).toBe(200);
    expect(await viewRes.json<QuestionJson>()).not.toHaveProperty("points");

    await startSubmission(learner.token, worksheet.id);
    const answerRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}/answer`,
        "POST",
        learner.token,
        {
          answers: [
            {
              slotId: question.answerSlots[0].id,
              answerText: "Paris",
            },
          ],
        },
      ),
      undefined,
      env,
    );
    expect(answerRes.status).toBe(201);
    const answerBody = await answerRes.json<{ question: QuestionJson }>();
    expect(answerBody.question).not.toHaveProperty("points");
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

    const resultView = spec.components.schemas.ResultView?.properties ?? {};
    expect(resultView).toHaveProperty("correctCount");
    expect(resultView).toHaveProperty("questionCount");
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
