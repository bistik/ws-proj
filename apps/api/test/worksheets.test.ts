import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

// Shape of a worksheet in the API responses.
type Worksheet = {
  id: string;
  title: string;
  userId: string;
  isPublished: boolean;
  unitId: string | null;
  createdAt: string;
  updatedAt: string;
};

// Shape of the list response.
type ListResponse = {
  worksheets: Worksheet[];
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
  await env.DB.prepare("UPDATE user SET role = ?, email_verified = 1 WHERE id = ?")
    .bind("teacher", body.user.id)
    .run();
  return { token: body.token, userId: body.user.id };
}

// Create one worksheet for the given user. An optional unitId assigns
// the worksheet to a unit.
async function createWorksheet(token: string, title: string, unitId?: string) {
  const res = await app.request(
    authRequest(
      "/api/v1/worksheets",
      "POST",
      token,
      unitId === undefined ? { title } : { title, unitId },
    ),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/worksheets must create the worksheet").toBe(201);
  return res.json<Worksheet>();
}

// Create one unit for the given user. Return the response body.
async function createUnit(token: string, title: string) {
  const res = await app.request(
    authRequest("/api/v1/units", "POST", token, { title }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/units must create the unit").toBe(201);
  return res.json<Unit>();
}

// Soft delete one unit of the given user.
async function deleteUnit(token: string, unitId: string) {
  const res = await app.request(
    authRequest(`/api/v1/units/${unitId}`, "DELETE", token),
    undefined,
    env,
  );
  expect(res.status, "DELETE /api/v1/units/{id} must delete the unit").toBe(204);
}

// Shape of a unit in the API responses.
type Unit = {
  id: string;
  title: string;
  userId: string;
  createdAt: string;
  updatedAt: string;
};

// Create one short text question. Return the response body.
async function createQuestion(token: string, worksheetId: string) {
  const res = await app.request(
    authRequest(`/api/v1/worksheets/${worksheetId}/questions`, "POST", token, {
      questionType: "short_text",
      promptText: "Prompt",
      answerSlots: [
        {
          slotIndex: 1,
          slotLabel: "Answer",
          expectedAnswer: "Expected",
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
  return res.json<{ id: string }>();
}

// Publish or unpublish one worksheet. Return the worksheet from the
// response body.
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
  return res.json<Worksheet>();
}

// Insert one worksheet submission header with a fixed created_at. The
// list endpoints aggregate this table and the API cannot backdate a
// submission, so the tests write the rows directly.
async function insertWorksheetSubmission(
  userId: string,
  worksheetId: string,
  createdAt: number,
) {
  const id = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO worksheet_submission " +
      "(id, worksheet_id, user_id, status, created_at, updated_at) " +
      "VALUES (?, ?, ?, 'in_progress', ?, ?)",
  )
    .bind(id, worksheetId, userId, createdAt, createdAt)
    .run();
  return id;
}

describe("worksheets", () => {
  test("rejects unauthenticated requests with 401", async () => {
    const requests: Array<[string, string, unknown]> = [
      ["GET", "/api/v1/worksheets", undefined],
      ["GET", "/api/v1/worksheets/some-id", undefined],
      ["POST", "/api/v1/worksheets", { title: "No auth" }],
      ["PATCH", "/api/v1/worksheets/some-id", { title: "No auth" }],
      ["DELETE", "/api/v1/worksheets/some-id", undefined],
    ];

    for (const [method, path, body] of requests) {
      const res = await app.request(jsonRequest(path, method, body), undefined, env);
      expect(res.status, `${method} ${path}`).toBe(401);
      // Every error body is JSON, so a client can always parse it.
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(await res.json()).toEqual({ error: "Unauthorized" });
    }
  });

  test("creates a worksheet for the authenticated user", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest("/api/v1/worksheets", "POST", user.token, {
        title: "My worksheet",
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<Worksheet>();
    expect(body.id).toBeTruthy();
    expect(body.title).toBe("My worksheet");
    expect(body.userId).toBe(user.userId);
    // deleted_at is an internal column. The API must not expose it.
    expect(body).not.toHaveProperty("deletedAt");
  });

  test("rejects a create request without a title", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest("/api/v1/worksheets", "POST", user.token, {}),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
  });

  test("rejects a create request with an empty title", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest("/api/v1/worksheets", "POST", user.token, { title: "" }),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
  });

  test("rejects a create request with a title longer than 255 characters", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest("/api/v1/worksheets", "POST", user.token, {
        title: "x".repeat(256),
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
  });

  test("accepts a create request with a title of 255 characters", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest("/api/v1/worksheets", "POST", user.token, {
        title: "x".repeat(255),
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<Worksheet>();
    expect(body.title).toHaveLength(255);
  });

  test("lists only the worksheets of the authenticated user", async () => {
    const alice = await signUp();
    const bob = await signUp();
    await createWorksheet(alice.token, "Alice 1");
    await createWorksheet(alice.token, "Alice 2");
    await createWorksheet(bob.token, "Bob 1");

    const res = await app.request(
      authRequest("/api/v1/worksheets", "GET", alice.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<{ worksheets: Worksheet[] }>();
    expect(body.worksheets).toHaveLength(2);
    expect(
      body.worksheets.every((worksheet) => worksheet.userId === alice.userId),
    ).toBe(true);
  });

  test("returns an owned worksheet by id", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "My worksheet");

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Worksheet>();
    expect(body.id).toBe(worksheet.id);
    expect(body.title).toBe("My worksheet");
    expect(body.userId).toBe(user.userId);
  });

  test("hides a worksheet from a different user with 404", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const worksheet = await createWorksheet(alice.token, "Alice worksheet");

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "GET", bob.token),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
    // Every error body is JSON, so a client can always parse it.
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ error: "Worksheet not found" });
  });

  test("paginates the list with a default limit of 10", async () => {
    const user = await signUp();
    for (let i = 1; i <= 12; i++) {
      await createWorksheet(user.token, `Worksheet ${i}`);
    }

    const first = await app.request(
      authRequest("/api/v1/worksheets", "GET", user.token),
      undefined,
      env,
    );
    expect(first.status).toBe(200);
    const firstBody = await first.json<ListResponse>();
    expect(firstBody.worksheets).toHaveLength(10);
    expect(firstBody.page).toBe(1);
    expect(firstBody.limit).toBe(10);
    expect(firstBody.total).toBe(12);

    const second = await app.request(
      authRequest("/api/v1/worksheets?page=2", "GET", user.token),
      undefined,
      env,
    );
    expect(second.status).toBe(200);
    const secondBody = await second.json<ListResponse>();
    expect(secondBody.worksheets).toHaveLength(2);
    expect(secondBody.page).toBe(2);
    expect(secondBody.total).toBe(12);
  });

  test("rejects an invalid query value with 400", async () => {
    const user = await signUp();
    await createWorksheet(user.token, "My worksheet");

    const cases = [
      "/api/v1/worksheets?page=abc",
      "/api/v1/worksheets?page=0",
      "/api/v1/worksheets?limit=500",
      "/api/v1/worksheets?order=foo",
    ];

    for (const path of cases) {
      const res = await app.request(authRequest(path, "GET", user.token), undefined, env);
      expect(res.status, path).toBe(400);
    }
  });

  test("orders the list by creation date", async () => {
    const user = await signUp();
    await createWorksheet(user.token, "First");
    await createWorksheet(user.token, "Second");
    await createWorksheet(user.token, "Third");

    const asc = await app.request(
      authRequest("/api/v1/worksheets?order=asc", "GET", user.token),
      undefined,
      env,
    );
    expect(asc.status).toBe(200);
    const ascBody = await asc.json<ListResponse>();
    expect(ascBody.worksheets.map((worksheet) => worksheet.title)).toEqual([
      "First",
      "Second",
      "Third",
    ]);

    const desc = await app.request(
      authRequest("/api/v1/worksheets?order=desc", "GET", user.token),
      undefined,
      env,
    );
    expect(desc.status).toBe(200);
    const descBody = await desc.json<ListResponse>();
    expect(descBody.worksheets.map((worksheet) => worksheet.title)).toEqual([
      "Third",
      "Second",
      "First",
    ]);
  });

  test("updates the title of an owned worksheet", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Old title");

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "PATCH", user.token, {
        title: "New title",
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Worksheet>();
    expect(body.id).toBe(worksheet.id);
    expect(body.title).toBe("New title");
  });

  test("hides an update of a worksheet from a different user with 404", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const worksheet = await createWorksheet(alice.token, "Alice worksheet");

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "PATCH", bob.token, {
        title: "Bob title",
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
  });

  test("deletes an owned worksheet and returns 204", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "To delete");

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "DELETE", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(204);
  });

  test("hides a delete of a worksheet from a different user with 404", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const worksheet = await createWorksheet(alice.token, "Alice worksheet");

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "DELETE", bob.token),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
  });

  test("hides a soft-deleted worksheet from the list", async () => {
    const user = await signUp();
    const keep = await createWorksheet(user.token, "Keep");
    const remove = await createWorksheet(user.token, "Remove");

    const deleteRes = await app.request(
      authRequest(`/api/v1/worksheets/${remove.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const res = await app.request(
      authRequest("/api/v1/worksheets", "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<{ worksheets: Worksheet[] }>();
    expect(body.worksheets).toHaveLength(1);
    expect(body.worksheets[0].id).toBe(keep.id);
  });

  test("hides a soft-deleted worksheet from the view", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "To delete");

    const deleteRes = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
  });

  test("rejects an update of a soft-deleted worksheet", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "To delete");

    const deleteRes = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "PATCH", user.token, {
        title: "Updated title",
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
  });
});

describe("worksheet publish flag", () => {
  test("returns isPublished false for a new worksheet", async () => {
    const user = await signUp();

    const worksheet = await createWorksheet(user.token, "Publish target");

    expect(worksheet.isPublished).toBe(false);
  });

  test("sets isPublished to true and back to false with PATCH", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Publish target");

    const published = await setPublished(user.token, worksheet.id, true);
    expect(published.isPublished).toBe(true);

    const unpublished = await setPublished(user.token, worksheet.id, false);
    expect(unpublished.isPublished).toBe(false);
  });

  test("returns isPublished in the list and detail views", async () => {
    const user = await signUp();
    const draft = await createWorksheet(user.token, "Draft");
    const publishedSheet = await createWorksheet(user.token, "Published");
    await setPublished(user.token, publishedSheet.id, true);

    const list = await app.request(
      authRequest("/api/v1/worksheets", "GET", user.token),
      undefined,
      env,
    );
    expect(list.status).toBe(200);
    const listBody = await list.json<ListResponse>();
    const byId = new Map(
      listBody.worksheets.map((sheet) => [sheet.id, sheet.isPublished]),
    );
    expect(byId.get(draft.id)).toBe(false);
    expect(byId.get(publishedSheet.id)).toBe(true);

    const detail = await app.request(
      authRequest(`/api/v1/worksheets/${publishedSheet.id}`, "GET", user.token),
      undefined,
      env,
    );
    expect(detail.status).toBe(200);
    const detailBody = await detail.json<Worksheet>();
    expect(detailBody.isPublished).toBe(true);
  });

  test("accepts a title and isPublished in one PATCH", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Old title");

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "PATCH", user.token, {
        title: "New title",
        isPublished: true,
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Worksheet>();
    expect(body.title).toBe("New title");
    expect(body.isPublished).toBe(true);
  });

  test("rejects a question create with 400 while published", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Lock create");
    await setPublished(user.token, worksheet.id, true);

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
        questionType: "short_text",
        promptText: "Prompt",
        answerSlots: [
          {
            slotIndex: 1,
            slotLabel: "Answer",
            expectedAnswer: "Expected",
          },
        ],
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
    const body = await res.json<{ error: string }>();
    expect(body.error).toMatch(/published/i);
  });

  test("rejects a question update with 400 while published", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Lock update");
    const question = await createQuestion(user.token, worksheet.id);
    await setPublished(user.token, worksheet.id, true);

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        user.token,
        { promptText: "New prompt" },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
    const body = await res.json<{ error: string }>();
    expect(body.error).toMatch(/published/i);
  });

  test("rejects a question delete with 400 while published", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Lock delete");
    const question = await createQuestion(user.token, worksheet.id);
    await setPublished(user.token, worksheet.id, true);

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "DELETE",
        user.token,
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
    const body = await res.json<{ error: string }>();
    expect(body.error).toMatch(/published/i);
  });

  test("still updates the title while published", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Old title");
    await setPublished(user.token, worksheet.id, true);

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "PATCH", user.token, {
        title: "New title",
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Worksheet>();
    expect(body.title).toBe("New title");
  });

  test("allows question create, update, and delete again after unpublish", async () => {
    const user = await signUp();
    const worksheet = await createWorksheet(user.token, "Lock cycle");
    const question = await createQuestion(user.token, worksheet.id);
    await setPublished(user.token, worksheet.id, true);
    await setPublished(user.token, worksheet.id, false);

    const createRes = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}/questions`, "POST", user.token, {
        questionType: "short_text",
        promptText: "Prompt",
        answerSlots: [
          {
            slotIndex: 1,
            slotLabel: "Answer",
            expectedAnswer: "Expected",
          },
        ],
      }),
      undefined,
      env,
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json<{ id: string }>();

    const updateRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        user.token,
        { promptText: "New prompt" },
      ),
      undefined,
      env,
    );
    expect(updateRes.status).toBe(200);

    const deleteRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${created.id}`,
        "DELETE",
        user.token,
      ),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);
  });
});

describe("worksheet list submission fields", () => {
  // Fixed submission timestamps in seconds. See insertWorksheetSubmission.
  const SUBMISSION_TIME = 1_700_000_000;

  // Shape of a list row with the submission fields of issue #87.
  type WorksheetWithSubmissions = Worksheet & {
    submissionCount: number;
    latestSubmissionAt: string | null;
  };

  test("filters the list by hasSubmissions", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const filled = await createWorksheet(owner.token, "With submission");
    await createWorksheet(owner.token, "Without submission");
    // Any authenticated user starts a submission. An in_progress row
    // counts for the filter.
    const startRes = await app.request(
      authRequest(`/api/v1/worksheets/${filled.id}/submissions`, "POST", learner.token),
      undefined,
      env,
    );
    expect(startRes.status).toBe(201);

    const res = await app.request(
      authRequest("/api/v1/worksheets?hasSubmissions=true", "GET", owner.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<{ worksheets: Worksheet[] }>();
    expect(body.worksheets.map((worksheet) => worksheet.title)).toEqual([
      "With submission",
    ]);
  });

  test("orders the list by latest submission", async () => {
    const owner = await signUp();
    const old = await createWorksheet(owner.token, "Old submission");
    const newest = await createWorksheet(owner.token, "Newest submission");
    const none = await createWorksheet(owner.token, "No submission");
    await insertWorksheetSubmission(owner.userId, old.id, SUBMISSION_TIME);
    await insertWorksheetSubmission(owner.userId, newest.id, SUBMISSION_TIME + 60);

    const res = await app.request(
      authRequest(
        "/api/v1/worksheets?order=latest_submission",
        "GET",
        owner.token,
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<{ worksheets: Worksheet[] }>();
    // Newest submission first. The worksheet without a submission
    // sorts last.
    expect(body.worksheets.map((worksheet) => worksheet.title)).toEqual([
      "Newest submission",
      "Old submission",
      "No submission",
    ]);
  });

  test("includes the submission count and the latest submission date in each row", async () => {
    const owner = await signUp();
    const learnerA = await signUp();
    const learnerB = await signUp();
    const filled = await createWorksheet(owner.token, "Filled worksheet");
    const empty = await createWorksheet(owner.token, "Empty worksheet");
    await insertWorksheetSubmission(learnerA.userId, filled.id, SUBMISSION_TIME);
    await insertWorksheetSubmission(
      learnerB.userId,
      filled.id,
      SUBMISSION_TIME + 60,
    );

    const res = await app.request(
      authRequest("/api/v1/worksheets", "GET", owner.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<{ worksheets: WorksheetWithSubmissions[] }>();
    const filledRow = body.worksheets.find(
      (worksheet) => worksheet.id === filled.id,
    );
    expect(filledRow?.submissionCount).toBe(2);
    expect(filledRow?.latestSubmissionAt).toBe(
      new Date((SUBMISSION_TIME + 60) * 1000).toISOString(),
    );
    const emptyRow = body.worksheets.find(
      (worksheet) => worksheet.id === empty.id,
    );
    expect(emptyRow?.submissionCount).toBe(0);
    expect(emptyRow?.latestSubmissionAt).toBeNull();
  });

  test("reflects the hasSubmissions filter in the total and paginates", async () => {
    const owner = await signUp();
    for (const title of ["Filled 1", "Filled 2", "Filled 3"]) {
      const worksheet = await createWorksheet(owner.token, title);
      await insertWorksheetSubmission(owner.userId, worksheet.id, SUBMISSION_TIME);
    }
    await createWorksheet(owner.token, "Empty 1");
    await createWorksheet(owner.token, "Empty 2");

    const first = await app.request(
      authRequest(
        "/api/v1/worksheets?hasSubmissions=true&limit=2",
        "GET",
        owner.token,
      ),
      undefined,
      env,
    );
    expect(first.status).toBe(200);
    const firstBody = await first.json<ListResponse>();
    expect(firstBody.worksheets).toHaveLength(2);
    // total counts the worksheets with submissions only.
    expect(firstBody.total).toBe(3);

    const second = await app.request(
      authRequest(
        "/api/v1/worksheets?hasSubmissions=true&limit=2&page=2",
        "GET",
        owner.token,
      ),
      undefined,
      env,
    );
    expect(second.status).toBe(200);
    const secondBody = await second.json<ListResponse>();
    expect(secondBody.worksheets).toHaveLength(1);
    expect(secondBody.total).toBe(3);
  });
});

describe("worksheet unit field", () => {
  test("assigns a unit on create and returns the same unitId", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");

    const res = await app.request(
      authRequest("/api/v1/worksheets", "POST", user.token, {
        title: "My worksheet",
        unitId: unit.id,
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<Worksheet>();
    expect(body.unitId).toBe(unit.id);
  });

  test("creates a worksheet without a unit when the field is missing or null", async () => {
    const user = await signUp();

    const missing = await app.request(
      authRequest("/api/v1/worksheets", "POST", user.token, {
        title: "Missing field",
      }),
      undefined,
      env,
    );
    expect(missing.status).toBe(201);
    expect((await missing.json<Worksheet>()).unitId).toBeNull();

    const nullField = await app.request(
      authRequest("/api/v1/worksheets", "POST", user.token, {
        title: "Null field",
        unitId: null,
      }),
      undefined,
      env,
    );
    expect(nullField.status).toBe(201);
    expect((await nullField.json<Worksheet>()).unitId).toBeNull();
  });

  test("rejects a create with an unknown unit id", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest("/api/v1/worksheets", "POST", user.token, {
        title: "Bad unit",
        unitId: "no-such-unit",
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Unit not found" });
  });

  test("rejects a create with a soft-deleted unit id", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "Old unit");
    await deleteUnit(user.token, unit.id);

    const res = await app.request(
      authRequest("/api/v1/worksheets", "POST", user.token, {
        title: "Deleted unit",
        unitId: unit.id,
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Unit not found" });
  });

  test("rejects a create with a unit of another user", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const bobUnit = await createUnit(bob.token, "Bob unit");

    const res = await app.request(
      authRequest("/api/v1/worksheets", "POST", alice.token, {
        title: "Foreign unit",
        unitId: bobUnit.id,
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Unit not found" });
  });

  test("assigns a unit with PATCH", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const worksheet = await createWorksheet(user.token, "No unit yet");

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "PATCH", user.token, {
        unitId: unit.id,
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Worksheet>();
    expect(body.unitId).toBe(unit.id);
  });

  test("removes the unit assignment with a null unitId in PATCH", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const worksheet = await createWorksheet(user.token, "With unit");

    const assign = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "PATCH", user.token, {
        unitId: unit.id,
      }),
      undefined,
      env,
    );
    expect(assign.status).toBe(200);

    const remove = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "PATCH", user.token, {
        unitId: null,
      }),
      undefined,
      env,
    );

    expect(remove.status).toBe(200);
    const body = await remove.json<Worksheet>();
    expect(body.unitId).toBeNull();
  });

  test("keeps the unit assignment when the field is missing in PATCH", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const worksheet = await createWorksheet(user.token, "With unit");

    const assign = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "PATCH", user.token, {
        unitId: unit.id,
      }),
      undefined,
      env,
    );
    expect(assign.status).toBe(200);

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "PATCH", user.token, {
        title: "New title",
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Worksheet>();
    expect(body.title).toBe("New title");
    expect(body.unitId).toBe(unit.id);
  });

  test("accepts a PATCH with only unitId in the body", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const worksheet = await createWorksheet(user.token, "No unit yet");

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "PATCH", user.token, {
        unitId: unit.id,
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Worksheet>();
    expect(body.unitId).toBe(unit.id);
  });

  test("rejects a PATCH with a unit of another user", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const bobUnit = await createUnit(bob.token, "Bob unit");
    const worksheet = await createWorksheet(alice.token, "Alice worksheet");

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "PATCH", alice.token, {
        unitId: bobUnit.id,
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Unit not found" });
  });

  test("returns unitId in the view and list responses", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");

    const withUnitRes = await app.request(
      authRequest("/api/v1/worksheets", "POST", user.token, {
        title: "With unit",
        unitId: unit.id,
      }),
      undefined,
      env,
    );
    expect(withUnitRes.status).toBe(201);
    const withUnit = await withUnitRes.json<Worksheet>();

    const withoutUnit = await createWorksheet(user.token, "Without unit");

    const view = await app.request(
      authRequest(`/api/v1/worksheets/${withUnit.id}`, "GET", user.token),
      undefined,
      env,
    );
    expect(view.status).toBe(200);
    const viewBody = await view.json<Worksheet>();
    expect(viewBody.unitId).toBe(unit.id);

    const list = await app.request(
      authRequest("/api/v1/worksheets", "GET", user.token),
      undefined,
      env,
    );
    expect(list.status).toBe(200);
    const listBody = await list.json<ListResponse>();
    const byId = new Map(listBody.worksheets.map((sheet) => [sheet.id, sheet.unitId]));
    expect(byId.get(withUnit.id)).toBe(unit.id);
    expect(byId.get(withoutUnit.id)).toBeNull();
  });

  test("accepts a unitId change while the worksheet is published", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    const worksheet = await createWorksheet(user.token, "Published");
    await setPublished(user.token, worksheet.id, true);

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "PATCH", user.token, {
        unitId: unit.id,
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Worksheet>();
    expect(body.unitId).toBe(unit.id);
  });

  test("clears the stored unitId when the unit is soft-deleted", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");

    const createRes = await app.request(
      authRequest("/api/v1/worksheets", "POST", user.token, {
        title: "Linked worksheet",
        unitId: unit.id,
      }),
      undefined,
      env,
    );
    expect(createRes.status).toBe(201);
    const worksheet = await createRes.json<Worksheet>();

    await deleteUnit(user.token, unit.id);

    const res = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Worksheet>();
    expect(body.unitId).toBeNull();
  });
});

describe("worksheet list unit filter", () => {
  test("filters the list by unitId with a correct total and pagination", async () => {
    const user = await signUp();
    const unitA = await createUnit(user.token, "Unit A");
    const unitB = await createUnit(user.token, "Unit B");
    await createWorksheet(user.token, "A 1", unitA.id);
    await createWorksheet(user.token, "A 2", unitA.id);
    await createWorksheet(user.token, "A 3", unitA.id);
    await createWorksheet(user.token, "B 1", unitB.id);
    await createWorksheet(user.token, "No unit");

    const first = await app.request(
      authRequest(`/api/v1/worksheets?unitId=${unitA.id}`, "GET", user.token),
      undefined,
      env,
    );
    expect(first.status).toBe(200);
    const firstBody = await first.json<ListResponse>();
    expect(firstBody.worksheets.map((sheet) => sheet.title)).toEqual([
      "A 3",
      "A 2",
      "A 1",
    ]);
    expect(firstBody.total).toBe(3);

    const second = await app.request(
      authRequest(
        `/api/v1/worksheets?unitId=${unitA.id}&limit=2`,
        "GET",
        user.token,
      ),
      undefined,
      env,
    );
    expect(second.status).toBe(200);
    const secondBody = await second.json<ListResponse>();
    expect(secondBody.worksheets.map((sheet) => sheet.title)).toEqual([
      "A 3",
      "A 2",
    ]);
    expect(secondBody.total).toBe(3);

    const third = await app.request(
      authRequest(
        `/api/v1/worksheets?unitId=${unitA.id}&limit=2&page=2`,
        "GET",
        user.token,
      ),
      undefined,
      env,
    );
    expect(third.status).toBe(200);
    const thirdBody = await third.json<ListResponse>();
    expect(thirdBody.worksheets.map((sheet) => sheet.title)).toEqual(["A 1"]);
    expect(thirdBody.total).toBe(3);
  });

  test("answers an empty list for a unit without worksheets", async () => {
    const user = await signUp();
    const unitA = await createUnit(user.token, "Unit A");
    const unitB = await createUnit(user.token, "Unit B");
    await createWorksheet(user.token, "A 1", unitA.id);

    const res = await app.request(
      authRequest(`/api/v1/worksheets?unitId=${unitB.id}`, "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<ListResponse>();
    expect(body.worksheets).toEqual([]);
    expect(body.total).toBe(0);
  });

  test("answers an empty list for an unknown unit id", async () => {
    const user = await signUp();
    await createWorksheet(user.token, "My worksheet");

    const res = await app.request(
      authRequest("/api/v1/worksheets?unitId=no-such-unit", "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<ListResponse>();
    expect(body.worksheets).toEqual([]);
    expect(body.total).toBe(0);
  });

  test("answers an empty list for a unit of another user", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const aliceUnit = await createUnit(alice.token, "Alice unit");
    const bobUnit = await createUnit(bob.token, "Bob unit");
    await createWorksheet(alice.token, "Alice sheet", aliceUnit.id);

    const res = await app.request(
      authRequest(`/api/v1/worksheets?unitId=${bobUnit.id}`, "GET", alice.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<ListResponse>();
    expect(body.worksheets).toEqual([]);
    expect(body.total).toBe(0);
  });

  test("returns no worksheets for a soft-deleted unit", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "My unit");
    await createWorksheet(user.token, "Linked", unit.id);
    await createWorksheet(user.token, "Free");
    await deleteUnit(user.token, unit.id);

    const res = await app.request(
      authRequest(`/api/v1/worksheets?unitId=${unit.id}`, "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<ListResponse>();
    expect(body.worksheets).toEqual([]);
    expect(body.total).toBe(0);
  });

  test("combines the unitId filter with hasSubmissions and order", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const unitA = await createUnit(owner.token, "Unit A");
    const unitB = await createUnit(owner.token, "Unit B");
    const aFilled1 = await createWorksheet(owner.token, "A filled 1", unitA.id);
    const aFilled2 = await createWorksheet(owner.token, "A filled 2", unitA.id);
    await createWorksheet(owner.token, "A empty", unitA.id);
    const bFilled = await createWorksheet(owner.token, "B filled", unitB.id);

    // Any authenticated user starts a submission. One learner can start
    // one submission per worksheet.
    for (const sheet of [aFilled1, aFilled2, bFilled]) {
      const start = await app.request(
        authRequest(
          `/api/v1/worksheets/${sheet.id}/submissions`,
          "POST",
          learner.token,
        ),
        undefined,
        env,
      );
      expect(start.status).toBe(201);
    }

    const filtered = await app.request(
      authRequest(
        `/api/v1/worksheets?unitId=${unitA.id}&hasSubmissions=true`,
        "GET",
        owner.token,
      ),
      undefined,
      env,
    );
    expect(filtered.status).toBe(200);
    const filteredBody = await filtered.json<ListResponse>();
    expect(filteredBody.worksheets.map((sheet) => sheet.title)).toEqual([
      "A filled 2",
      "A filled 1",
    ]);
    expect(filteredBody.total).toBe(2);

    const ordered = await app.request(
      authRequest(
        `/api/v1/worksheets?unitId=${unitA.id}&order=asc`,
        "GET",
        owner.token,
      ),
      undefined,
      env,
    );
    expect(ordered.status).toBe(200);
    const orderedBody = await ordered.json<ListResponse>();
    expect(orderedBody.worksheets.map((sheet) => sheet.title)).toEqual([
      "A filled 1",
      "A filled 2",
      "A empty",
    ]);
    expect(orderedBody.total).toBe(3);
  });

  test("rejects an empty unitId with 400", async () => {
    const user = await signUp();
    await createWorksheet(user.token, "My worksheet");

    const res = await app.request(
      authRequest("/api/v1/worksheets?unitId=", "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
  });

  test("documents the unitId parameter in the OpenAPI document", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);

    const spec = await res.json<{
      paths: Record<
        string,
        Record<string, { parameters?: Array<{ name: string; in: string }> }>
      >;
    }>();
    const list = spec.paths["/api/v1/worksheets"].get;
    const unitId = list.parameters?.find(
      (parameter) => parameter.name === "unitId",
    );
    expect(unitId?.in).toBe("query");
  });
});

// Shape of one question option in an owner view response.
type QuestionOption = {
  id: string;
  label: string;
  position: number;
  isCorrect: boolean;
};

// Shape of one answer slot in an owner view response.
type AnswerSlot = {
  id: string;
  slotIndex: number;
  slotLabel: string | null;
  expectedAnswer: string | null;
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

// Send POST /api/v1/worksheets/{id}/copy. The request has no body.
function copyWorksheetRequest(token: string | undefined, worksheetId: string) {
  return app.request(
    token === undefined
      ? jsonRequest(`/api/v1/worksheets/${worksheetId}/copy`, "POST")
      : authRequest(`/api/v1/worksheets/${worksheetId}/copy`, "POST", token),
    undefined,
    env,
  );
}

// Copy one worksheet. Return the new worksheet from the 201 response.
async function copyWorksheet(token: string, worksheetId: string) {
  const res = await copyWorksheetRequest(token, worksheetId);
  expect(
    res.status,
    "POST /api/v1/worksheets/{id}/copy must copy the worksheet",
  ).toBe(201);
  return res.json<Worksheet>();
}

// Read one worksheet of the given user.
async function getWorksheet(token: string, worksheetId: string) {
  const res = await app.request(
    authRequest(`/api/v1/worksheets/${worksheetId}`, "GET", token),
    undefined,
    env,
  );
  expect(res.status, "GET /api/v1/worksheets/{id} must return the worksheet").toBe(
    200,
  );
  return res.json<Worksheet>();
}

// Create one question with the given body. Return the owner view.
async function postQuestion(token: string, worksheetId: string, body: unknown) {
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
  expect(
    res.status,
    "POST /api/v1/worksheets/{id}/questions must create the question",
  ).toBe(201);
  return res.json<Question>();
}

// List the active questions of one worksheet in the owner view.
async function listQuestions(token: string, worksheetId: string) {
  const res = await app.request(
    authRequest(`/api/v1/worksheets/${worksheetId}/questions`, "GET", token),
    undefined,
    env,
  );
  expect(
    res.status,
    "GET /api/v1/worksheets/{id}/questions must list the questions",
  ).toBe(200);
  return (await res.json<{ questions: Question[] }>()).questions;
}

// Keep only the copied question content without ids and timestamps.
function questionContent(question: Question) {
  return {
    position: question.position,
    questionType: question.questionType,
    promptText: question.promptText,
    promptImageUrl: question.promptImageUrl,
    options: question.options.map((option) => ({
      label: option.label,
      position: option.position,
      isCorrect: option.isCorrect,
    })),
    answerSlots: question.answerSlots.map((slot) => ({
      slotIndex: slot.slotIndex,
      slotLabel: slot.slotLabel,
      expectedAnswer: slot.expectedAnswer,
      answerFormat: slot.answerFormat,
      fieldSize: slot.fieldSize,
    })),
  };
}

// Count the rows returned by a SELECT COUNT(*) query.
async function countRows(query: string, ...bindings: unknown[]) {
  const row = await env.DB.prepare(query)
    .bind(...bindings)
    .first<{ count: number }>();
  return Number(row?.count ?? 0);
}

describe("copy worksheet endpoint", () => {
  test("copies a worksheet with choice and text questions", async () => {
    const user = await signUp();
    const source = await createWorksheet(user.token, "Algebra");
    const choice = await postQuestion(user.token, source.id, {
      position: 1,
      questionType: "single_choice",
      promptText: "Pick the sum",
      promptImageUrl: "https://example.com/sum.png",
      options: [
        { label: "Two", position: 1, isCorrect: false },
        { label: "Four", position: 2, isCorrect: true },
      ],
    });
    const text = await postQuestion(user.token, source.id, {
      position: 2,
      questionType: "multi_text",
      promptText: "Show your work",
      promptImageUrl: null,
      answerSlots: [
        {
          slotIndex: 1,
          slotLabel: "Step",
          expectedAnswer: "2+2",
          answerFormat: "text",
          fieldSize: "large",
        },
        {
          slotIndex: 2,
          slotLabel: "Result",
          expectedAnswer: "4",
          answerFormat: "number",
          fieldSize: "small",
        },
      ],
    });

    const res = await copyWorksheetRequest(user.token, source.id);
    expect(res.status).toBe(201);
    const copy = await res.json<Worksheet>();
    expect(copy.id).not.toBe(source.id);
    expect(copy.title).toBe("Copy of Algebra");
    expect(copy.userId).toBe(user.userId);
    expect(copy.unitId).toBeNull();
    expect(copy.isPublished).toBe(false);
    expect(typeof copy.createdAt).toBe("string");
    expect(typeof copy.updatedAt).toBe("string");
    expect(Object.keys(copy).sort()).toEqual([
      "createdAt",
      "id",
      "isPublished",
      "position",
      "title",
      "unitId",
      "updatedAt",
      "userId",
    ]);

    const sourceQuestions = await listQuestions(user.token, source.id);
    const copiedQuestions = await listQuestions(user.token, copy.id);
    expect(copiedQuestions).toHaveLength(2);
    expect(copiedQuestions.map(questionContent)).toEqual(
      sourceQuestions.map(questionContent),
    );

    const sourceIds = new Set([
      ...sourceQuestions.flatMap((question) => [
        question.id,
        ...question.options.map((option) => option.id),
        ...question.answerSlots.map((slot) => slot.id),
      ]),
    ]);
    for (const question of copiedQuestions) {
      expect(question.worksheetId).toBe(copy.id);
      expect(sourceIds.has(question.id)).toBe(false);
      for (const option of question.options) {
        expect(sourceIds.has(option.id)).toBe(false);
      }
      for (const slot of question.answerSlots) {
        expect(sourceIds.has(slot.id)).toBe(false);
      }
    }
    expect(copiedQuestions[0].id).not.toBe(choice.id);
    expect(copiedQuestions[1].id).not.toBe(text.id);
  });

  test("copies a published worksheet to a draft", async () => {
    const user = await signUp();
    const source = await createWorksheet(user.token, "Published");
    await setPublished(user.token, source.id, true);

    const copy = await copyWorksheet(user.token, source.id);

    expect(copy.isPublished).toBe(false);
    expect(copy.id).not.toBe(source.id);
    expect((await getWorksheet(user.token, source.id)).isPublished).toBe(true);
  });

  test("prefixes the copied title and truncates a maximum-length title to 255 characters", async () => {
    const user = await signUp();
    const longest = await createWorksheet(user.token, "x".repeat(255));

    const longestCopy = await copyWorksheet(user.token, longest.id);

    expect(longestCopy.title).toBe(`Copy of ${"x".repeat(247)}`);
    expect(longestCopy.title).toHaveLength(255);

    const withSpaces = await createWorksheet(
      user.token,
      `${"a".repeat(245)}  ${"b".repeat(8)}`,
    );

    const spacedCopy = await copyWorksheet(user.token, withSpaces.id);

    expect(spacedCopy.title).toBe(`Copy of ${"a".repeat(245)}`);
    expect(spacedCopy.title.endsWith(" ")).toBe(false);
  });

  test("copies the unit of a worksheet and keeps a missing unit null", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "Algebra unit");
    const linked = await createWorksheet(user.token, "Linked", unit.id);
    const free = await createWorksheet(user.token, "Free");

    const linkedCopy = await copyWorksheet(user.token, linked.id);
    const freeCopy = await copyWorksheet(user.token, free.id);

    expect(linkedCopy.unitId).toBe(unit.id);
    expect(freeCopy.unitId).toBeNull();
  });

  test("answers 404 for an unknown, soft-deleted, or foreign worksheet and 401 without a session", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const active = await createWorksheet(alice.token, "Active");
    const removed = await createWorksheet(alice.token, "Removed");
    const deleteRes = await app.request(
      authRequest(`/api/v1/worksheets/${removed.id}`, "DELETE", alice.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const cases: Array<[string, string, string]> = [
      ["unknown", alice.token, "no-such-worksheet"],
      ["soft-deleted", alice.token, removed.id],
      ["foreign", bob.token, active.id],
    ];
    for (const [label, token, worksheetId] of cases) {
      const res = await copyWorksheetRequest(token, worksheetId);
      expect(res.status, label).toBe(404);
      expect(res.headers.get("content-type"), label).toContain("application/json");
      expect(await res.json(), label).toEqual({ error: "Worksheet not found" });
    }

    const anonymous = await copyWorksheetRequest(undefined, active.id);
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get("content-type")).toContain("application/json");
    expect(await anonymous.json()).toEqual({ error: "Unauthorized" });
  });

  test("skips soft-deleted questions and soft-deleted options", async () => {
    const user = await signUp();
    const source = await createWorksheet(user.token, "Source");
    const activeChoice = await postQuestion(user.token, source.id, {
      position: 1,
      questionType: "single_choice",
      promptText: "Keep me",
      options: [
        { label: "A", position: 1, isCorrect: true },
        { label: "B", position: 2, isCorrect: false },
        { label: "C", position: 3, isCorrect: false },
      ],
    });
    const removedQuestion = await postQuestion(user.token, source.id, {
      position: 2,
      questionType: "short_text",
      promptText: "Remove me",
      answerSlots: [
        { slotIndex: 1, slotLabel: "Answer", expectedAnswer: "Expected" },
      ],
    });

    const deleteOptionRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${source.id}/questions/${activeChoice.id}/options/${activeChoice.options[2].id}`,
        "DELETE",
        user.token,
      ),
      undefined,
      env,
    );
    expect(deleteOptionRes.status).toBe(204);
    const deleteQuestionRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${source.id}/questions/${removedQuestion.id}`,
        "DELETE",
        user.token,
      ),
      undefined,
      env,
    );
    expect(deleteQuestionRes.status).toBe(204);

    const copy = await copyWorksheet(user.token, source.id);
    const copied = await listQuestions(user.token, copy.id);

    expect(copied).toHaveLength(1);
    expect(copied[0].id).not.toBe(activeChoice.id);
    expect(copied[0].promptText).toBe("Keep me");
    expect(
      copied[0].options.map((option) => ({
        label: option.label,
        position: option.position,
        isCorrect: option.isCorrect,
      })),
    ).toEqual([
      { label: "A", position: 1, isCorrect: true },
      { label: "B", position: 2, isCorrect: false },
    ]);
    expect(copied[0].options.map((option) => option.id)).not.toContain(
      activeChoice.options[2].id,
    );
  });

  test("leaves the source worksheet and its questions unchanged", async () => {
    const user = await signUp();
    const unit = await createUnit(user.token, "Unit");
    const source = await createWorksheet(user.token, "Source", unit.id);
    await postQuestion(user.token, source.id, {
      position: 1,
      questionType: "single_choice",
      promptText: "Choice",
      options: [
        { label: "A", position: 1, isCorrect: true },
        { label: "B", position: 2, isCorrect: false },
      ],
    });
    await postQuestion(user.token, source.id, {
      position: 2,
      questionType: "short_text",
      promptText: "Text",
      answerSlots: [
        { slotIndex: 1, slotLabel: "Answer", expectedAnswer: "Expected" },
      ],
    });
    const worksheetBefore = await getWorksheet(user.token, source.id);
    const questionsBefore = await listQuestions(user.token, source.id);

    await copyWorksheet(user.token, source.id);

    expect(await getWorksheet(user.token, source.id)).toEqual(worksheetBefore);
    expect(await listQuestions(user.token, source.id)).toEqual(questionsBefore);
  });

  test("does not copy submissions or other child records", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const source = await createWorksheet(owner.token, "With records");
    const question = await postQuestion(owner.token, source.id, {
      position: 1,
      questionType: "short_text",
      promptText: "Prompt",
      answerSlots: [
        { slotIndex: 1, slotLabel: "Answer", expectedAnswer: "Expected" },
      ],
    });
    const submissionId = await insertWorksheetSubmission(
      learner.userId,
      source.id,
      1_700_000_000,
    );
    await env.DB.prepare(
      "INSERT INTO question_submission " +
        "(id, worksheet_submission_id, question_id) VALUES (?, ?, ?)",
    )
      .bind(crypto.randomUUID(), submissionId, question.id)
      .run();

    const badgeIds = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    for (const [index, badgeId] of badgeIds.entries()) {
      await env.DB.prepare(
        "INSERT INTO badge (id, title, url, created_by) VALUES (?, ?, ?, ?)",
      )
        .bind(
          badgeId,
          `Badge ${index}`,
          `https://example.com/badge-${index}.png`,
          owner.userId,
        )
        .run();
    }
    await env.DB.prepare(
      "INSERT INTO badge_earning " +
        "(id, user_id, badge_id, worksheet_submission_id, earned_at) " +
        "VALUES (?, ?, ?, ?, ?)",
    )
      .bind(
        crypto.randomUUID(),
        learner.userId,
        badgeIds[0],
        submissionId,
        1_700_000_000,
      )
      .run();
    await env.DB.prepare(
      "INSERT INTO badge_setting " +
        "(id, worksheet_id, completion_badge_id, silver_badge_id, " +
        "gold_badge_id, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(
        crypto.randomUUID(),
        source.id,
        badgeIds[0],
        badgeIds[1],
        badgeIds[2],
        owner.userId,
        owner.userId,
      )
      .run();

    const copy = await copyWorksheet(owner.token, source.id);

    expect(
      await countRows(
        "SELECT COUNT(*) AS count FROM worksheet_submission WHERE worksheet_id = ?",
        copy.id,
      ),
    ).toBe(0);
    expect(
      await countRows(
        "SELECT COUNT(*) AS count FROM worksheet_submission WHERE worksheet_id = ?",
        source.id,
      ),
    ).toBe(1);
    expect(
      await countRows(
        "SELECT COUNT(*) AS count FROM question_submission WHERE worksheet_submission_id = ?",
        submissionId,
      ),
    ).toBe(1);
    expect(
      await countRows(
        "SELECT COUNT(*) AS count FROM question_submission qs " +
          "JOIN question q ON q.id = qs.question_id WHERE q.worksheet_id = ?",
        copy.id,
      ),
    ).toBe(0);
    expect(
      await countRows(
        "SELECT COUNT(*) AS count FROM badge_earning WHERE worksheet_submission_id = ?",
        submissionId,
      ),
    ).toBe(1);
    expect(await countRows("SELECT COUNT(*) AS count FROM badge_earning")).toBe(1);
    expect(
      await countRows(
        "SELECT COUNT(*) AS count FROM badge_setting WHERE worksheet_id = ?",
        copy.id,
      ),
    ).toBe(0);
    expect(
      await countRows(
        "SELECT COUNT(*) AS count FROM badge_setting WHERE worksheet_id = ?",
        source.id,
      ),
    ).toBe(1);
    expect(await countRows("SELECT COUNT(*) AS count FROM badge_setting")).toBe(1);
  });

  test("copies a 50-question source with enough rows to exercise insert chunking", async () => {
    const user = await signUp();
    const source = await createWorksheet(user.token, "Large");
    const sourceQuestions: Question[] = [];
    for (let position = 1; position <= 50; position++) {
      if (position % 2 === 1) {
        sourceQuestions.push(
          await postQuestion(user.token, source.id, {
            position,
            questionType: "single_choice",
            promptText: `Choice ${position}`,
            options: [
              { label: `Right ${position}`, position: 1, isCorrect: true },
              { label: `Wrong ${position}`, position: 2, isCorrect: false },
            ],
          }),
        );
      } else {
        sourceQuestions.push(
          await postQuestion(user.token, source.id, {
            position,
            questionType: "multi_text",
            promptText: `Text ${position}`,
            answerSlots: [
              {
                slotIndex: 1,
                slotLabel: "First",
                expectedAnswer: `A${position}`,
              },
              {
                slotIndex: 2,
                slotLabel: "Second",
                expectedAnswer: `B${position}`,
              },
            ],
          }),
        );
      }
    }

    const copy = await copyWorksheet(user.token, source.id);
    const copied = await listQuestions(user.token, copy.id);

    expect(copied).toHaveLength(50);
    expect(copied.map(questionContent)).toEqual(
      sourceQuestions.map(questionContent),
    );
    expect(copied.reduce((sum, question) => sum + question.options.length, 0)).toBe(
      50,
    );
    expect(
      copied.reduce((sum, question) => sum + question.answerSlots.length, 0),
    ).toBe(50);

    const sourceIds = new Set([
      ...sourceQuestions.flatMap((question) => [
        question.id,
        ...question.options.map((option) => option.id),
        ...question.answerSlots.map((slot) => slot.id),
      ]),
    ]);
    const copiedIds = copied.flatMap((question) => [
      question.id,
      ...question.options.map((option) => option.id),
      ...question.answerSlots.map((slot) => slot.id),
    ]);
    expect(copiedIds.every((id) => !sourceIds.has(id))).toBe(true);
    expect(new Set(copiedIds).size).toBe(copiedIds.length);
  });

  test("shows the copy route in the OpenAPI document", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);

    const spec = await res.json<{
      paths: Record<string, Record<string, unknown>>;
    }>();
    const copyPath = spec.paths["/api/v1/worksheets/{id}/copy"];
    expect(copyPath).toBeDefined();
    expect(copyPath?.post).toBeDefined();
  });
});
