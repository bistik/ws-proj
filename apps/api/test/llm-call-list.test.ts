import { env } from "cloudflare:test";
import { beforeEach, describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

// Shape of one LLM call audit row in a list response.
type LlmCall = {
  id: string;
  userId: string;
  kind: string;
  worksheetId: string;
  sourceQuestionId: string;
  resultQuestionId: string | null;
  model: string;
  status: string;
  inputTokens: number | null;
  outputTokens: number | null;
  durationMs: number | null;
  createdAt: string;
};

// Shape of the LLM call list response.
type LlmCallListResponse = {
  llmCalls: LlmCall[];
  page: number;
  limit: number;
  total: number;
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
function authRequest(path: string, method: string, token: string) {
  return new Request(`${BASE_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Origin: ORIGIN,
      Authorization: `Bearer ${token}`,
    },
  });
}

// Sign up a user with the given role. Return the bearer token and id.
async function signUp(role: string) {
  const email = `llm-call-${crypto.randomUUID()}@example.com`;
  const res = await app.request(
    jsonRequest("/api/auth/sign-up/email", "POST", {
      name: "LLM Call User",
      email,
      password: "password123",
    }),
    undefined,
    env,
  );
  expect(res.status, "sign-up must create the user").toBe(200);
  const body = await res.json<{ token: string; user: { id: string } }>();
  await env.DB.prepare("UPDATE user SET role = ?, email_verified = 1 WHERE id = ?")
    .bind(role, body.user.id)
    .run();
  return { token: body.token, userId: body.user.id };
}

// Insert a worksheet and a question. Return both ids.
async function createWorksheetQuestion(userId: string) {
  const worksheetId = `worksheet-${crypto.randomUUID()}`;
  await env.DB.prepare(
    "INSERT INTO worksheet (id, title, user_id) VALUES (?, ?, ?)",
  )
    .bind(worksheetId, "LLM call worksheet", userId)
    .run();
  const sourceQuestionId = await insertQuestion(worksheetId, 1);
  return { worksheetId, sourceQuestionId };
}

// Insert one question of a worksheet at the given position.
async function insertQuestion(worksheetId: string, position: number) {
  const id = `question-${crypto.randomUUID()}`;
  await env.DB.prepare(
    "INSERT INTO question (id, worksheet_id, position, question_type) " +
      "VALUES (?, ?, ?, ?)",
  )
    .bind(id, worksheetId, position, "short_text")
    .run();
  return id;
}

// Input values of one inserted audit row.
type LlmCallInput = {
  userId: string;
  worksheetId: string;
  sourceQuestionId: string;
  resultQuestionId?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  durationMs?: number | null;
  createdAt: number;
};

// Insert one audit row with a controlled created_at value.
async function insertLlmCall(input: LlmCallInput) {
  const id = `llm-call-${crypto.randomUUID()}`;
  await env.DB.prepare(
    "INSERT INTO llm_call " +
      "(id, user_id, kind, worksheet_id, source_question_id, " +
      "result_question_id, model, status, input_tokens, output_tokens, " +
      "duration_ms, created_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(
      id,
      input.userId,
      "generate",
      input.worksheetId,
      input.sourceQuestionId,
      input.resultQuestionId ?? null,
      "test-model",
      "success",
      input.inputTokens ?? null,
      input.outputTokens ?? null,
      input.durationMs ?? null,
      input.createdAt,
    )
    .run();
  return id;
}

// Convert Unix seconds to the ISO string of the API response.
function iso(seconds: number) {
  return new Date(seconds * 1000).toISOString();
}

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM llm_call").run();
});

describe("llm call list", () => {
  test("lists one page of rows from different users for an admin", async () => {
    const admin = await signUp("admin");
    const firstUser = await signUp("user");
    const secondUser = await signUp("teacher");
    const firstFixture = await createWorksheetQuestion(firstUser.userId);
    const secondFixture = await createWorksheetQuestion(secondUser.userId);
    const resultQuestionId = await insertQuestion(
      firstFixture.worksheetId,
      2,
    );

    const firstId = await insertLlmCall({
      userId: firstUser.userId,
      worksheetId: firstFixture.worksheetId,
      sourceQuestionId: firstFixture.sourceQuestionId,
      resultQuestionId,
      inputTokens: 120,
      outputTokens: 80,
      durationMs: 950,
      createdAt: 1700000000,
    });
    const secondId = await insertLlmCall({
      userId: secondUser.userId,
      worksheetId: secondFixture.worksheetId,
      sourceQuestionId: secondFixture.sourceQuestionId,
      inputTokens: 10,
      outputTokens: 20,
      durationMs: 30,
      createdAt: 1700000100,
    });

    const res = await app.request(
      authRequest("/api/v1/llm-calls", "GET", admin.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<LlmCallListResponse>();
    expect(body.page).toBe(1);
    expect(body.limit).toBe(10);
    expect(body.total).toBe(2);
    expect(body.llmCalls).toEqual([
      {
        id: secondId,
        userId: secondUser.userId,
        kind: "generate",
        worksheetId: secondFixture.worksheetId,
        sourceQuestionId: secondFixture.sourceQuestionId,
        resultQuestionId: null,
        model: "test-model",
        status: "success",
        inputTokens: 10,
        outputTokens: 20,
        durationMs: 30,
        createdAt: iso(1700000100),
      },
      {
        id: firstId,
        userId: firstUser.userId,
        kind: "generate",
        worksheetId: firstFixture.worksheetId,
        sourceQuestionId: firstFixture.sourceQuestionId,
        resultQuestionId,
        model: "test-model",
        status: "success",
        inputTokens: 120,
        outputTokens: 80,
        durationMs: 950,
        createdAt: iso(1700000000),
      },
    ]);
  });

  test("uses default page, limit, and descending order", async () => {
    const admin = await signUp("admin");
    const fixture = await createWorksheetQuestion(admin.userId);
    const ids: string[] = [];
    for (let index = 0; index < 12; index += 1) {
      ids.push(
        await insertLlmCall({
          userId: admin.userId,
          worksheetId: fixture.worksheetId,
          sourceQuestionId: fixture.sourceQuestionId,
          createdAt: 1700001000 + index,
        }),
      );
    }

    const res = await app.request(
      authRequest("/api/v1/llm-calls", "GET", admin.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<LlmCallListResponse>();
    expect(body.page).toBe(1);
    expect(body.limit).toBe(10);
    expect(body.total).toBe(12);
    expect(body.llmCalls.map((row) => row.id)).toEqual(
      ids.slice(2).reverse(),
    );
  });

  test("returns the requested page slice and total", async () => {
    const admin = await signUp("admin");
    const fixture = await createWorksheetQuestion(admin.userId);
    const ids: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      ids.push(
        await insertLlmCall({
          userId: admin.userId,
          worksheetId: fixture.worksheetId,
          sourceQuestionId: fixture.sourceQuestionId,
          createdAt: 1700002000 + index,
        }),
      );
    }

    const res = await app.request(
      authRequest(
        "/api/v1/llm-calls?page=2&limit=2&order=desc",
        "GET",
        admin.token,
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<LlmCallListResponse>();
    expect(body.page).toBe(2);
    expect(body.limit).toBe(2);
    expect(body.total).toBe(5);
    expect(body.llmCalls.map((row) => row.id)).toEqual(
      [...ids].reverse().slice(2, 4),
    );
  });

  test("reverses row order with order=asc and order=desc", async () => {
    const admin = await signUp("admin");
    const fixture = await createWorksheetQuestion(admin.userId);
    const ids: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      ids.push(
        await insertLlmCall({
          userId: admin.userId,
          worksheetId: fixture.worksheetId,
          sourceQuestionId: fixture.sourceQuestionId,
          createdAt: 1700003000 + index,
        }),
      );
    }

    const ascRes = await app.request(
      authRequest("/api/v1/llm-calls?order=asc", "GET", admin.token),
      undefined,
      env,
    );
    const descRes = await app.request(
      authRequest("/api/v1/llm-calls?order=desc", "GET", admin.token),
      undefined,
      env,
    );

    expect(ascRes.status).toBe(200);
    expect(descRes.status).toBe(200);
    const ascBody = await ascRes.json<LlmCallListResponse>();
    const descBody = await descRes.json<LlmCallListResponse>();
    expect(ascBody.llmCalls.map((row) => row.id)).toEqual(ids);
    expect(descBody.llmCalls.map((row) => row.id)).toEqual(
      [...ids].reverse(),
    );
  });

  test("breaks equal created_at ties with rowid across pages", async () => {
    const admin = await signUp("admin");
    const fixture = await createWorksheetQuestion(admin.userId);
    const ids: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      ids.push(
        await insertLlmCall({
          userId: admin.userId,
          worksheetId: fixture.worksheetId,
          sourceQuestionId: fixture.sourceQuestionId,
          createdAt: 1700004000,
        }),
      );
    }

    const descIds: string[] = [];
    for (let page = 1; page <= 3; page += 1) {
      const res = await app.request(
        authRequest(
          `/api/v1/llm-calls?order=desc&limit=2&page=${page}`,
          "GET",
          admin.token,
        ),
        undefined,
        env,
      );
      expect(res.status).toBe(200);
      const body = await res.json<LlmCallListResponse>();
      descIds.push(...body.llmCalls.map((row) => row.id));
    }

    const ascIds: string[] = [];
    for (let page = 1; page <= 3; page += 1) {
      const res = await app.request(
        authRequest(
          `/api/v1/llm-calls?order=asc&limit=2&page=${page}`,
          "GET",
          admin.token,
        ),
        undefined,
        env,
      );
      expect(res.status).toBe(200);
      const body = await res.json<LlmCallListResponse>();
      ascIds.push(...body.llmCalls.map((row) => row.id));
    }

    expect(descIds).toEqual([...ids].reverse());
    expect(new Set(descIds).size).toBe(ids.length);
    expect(ascIds).toEqual(ids);
    expect(new Set(ascIds).size).toBe(ids.length);
  });

  test("serializes nullable fields as null", async () => {
    const admin = await signUp("admin");
    const fixture = await createWorksheetQuestion(admin.userId);
    const id = await insertLlmCall({
      userId: admin.userId,
      worksheetId: fixture.worksheetId,
      sourceQuestionId: fixture.sourceQuestionId,
      createdAt: 1700005000,
    });

    const res = await app.request(
      authRequest("/api/v1/llm-calls", "GET", admin.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<LlmCallListResponse>();
    expect(body.llmCalls).toHaveLength(1);
    const row = body.llmCalls[0];
    expect(row.id).toBe(id);
    expect(row.resultQuestionId).toBeNull();
    expect(row.inputTokens).toBeNull();
    expect(row.outputTokens).toBeNull();
    expect(row.durationMs).toBeNull();
    expect(row).toHaveProperty("resultQuestionId", null);
    expect(row).toHaveProperty("inputTokens", null);
    expect(row).toHaveProperty("outputTokens", null);
    expect(row).toHaveProperty("durationMs", null);
  });

  test("rejects invalid page, limit, or order with 400", async () => {
    const admin = await signUp("admin");
    const paths = [
      "/api/v1/llm-calls?page=abc",
      "/api/v1/llm-calls?page=0",
      "/api/v1/llm-calls?limit=0",
      "/api/v1/llm-calls?limit=101",
      "/api/v1/llm-calls?order=up",
    ];

    for (const path of paths) {
      const res = await app.request(
        authRequest(path, "GET", admin.token),
        undefined,
        env,
      );
      expect(res.status, path).toBe(400);
    }
  });

  test("rejects an unauthenticated request with 401", async () => {
    const res = await app.request(
      jsonRequest("/api/v1/llm-calls", "GET"),
      undefined,
      env,
    );

    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  test("rejects authenticated non-admin callers with 403", async () => {
    for (const role of ["user", "teacher"]) {
      const caller = await signUp(role);
      const res = await app.request(
        authRequest("/api/v1/llm-calls", "GET", caller.token),
        undefined,
        env,
      );

      expect(res.status, role).toBe(403);
      expect(await res.json()).toEqual({ error: "Forbidden" });
    }
  });
});
