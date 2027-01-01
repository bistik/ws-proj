import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

/**
 * Tests for the submission endpoints of issue #14. One learner holds
 * one submission per worksheet: start, list, result view, and
 * one-time graded answers.
 */

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

// Shape of one question option in a create response.
type QuestionOption = {
  id: string;
  label: string;
  position: number;
  isCorrect?: boolean;
};

// Shape of one answer slot in a create response.
type AnswerSlot = {
  id: string;
  slotIndex: number;
  slotLabel: string | null;
  expectedAnswer?: string | null;
};

// Shape of one question in a create response.
type Question = {
  id: string;
  worksheetId: string;
  position: number;
  questionType: string;
  promptText: string | null;
  promptImageUrl: string | null;
  options: QuestionOption[];
  answerSlots: AnswerSlot[];
};

// Shape of one submission header in a response.
type SubmissionHeader = {
  id: string;
  worksheetId: string;
  userId: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  gradedAt: string | null;
};

// Shape of one answer row in the result view.
type ViewAnswer = {
  slotId: string;
  answerText: string;
  isSlotCorrect: boolean | null;
};

// Shape of one question row in the result view.
type ViewQuestion = {
  questionId: string;
  position: number;
  questionType: string;
  promptText: string | null;
  promptImageUrl: string | null;
  selectedOptionIds: string[];
  selectedOptions: Array<{ id: string; label: string }>;
  answers: ViewAnswer[];
  isCorrect: boolean | null;
};

// Shape of the result view response.
type ResultView = SubmissionHeader & {
  correctCount: number;
  questionCount: number;
  questions: ViewQuestion[];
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

// Create one question with the given body. Return the response body.
async function createQuestion(
  token: string,
  worksheetId: string,
  body: unknown,
) {
  const res = await app.request(
    authRequest(`/api/v1/worksheets/${worksheetId}/questions`, "POST", token, body),
    undefined,
    env,
  );
  expect(
    res.status,
    "POST /api/v1/worksheets/{id}/questions must create the question",
  ).toBe(201);
  return res.json<Question>();
}

// Create one short text question with one slot of the given expected
// answer.
async function createTextQuestion(
  token: string,
  worksheetId: string,
  position: number,
  expectedAnswer: string,
) {
  return createQuestion(token, worksheetId, {
    position,
    questionType: "short_text",
    promptText: `Prompt ${position}`,
    answerSlots: [{ slotIndex: 1, slotLabel: "Answer", expectedAnswer }],
  });
}

// Path of the submission collection of one worksheet.
const submissionsPath = (worksheetId: string) =>
  `/api/v1/worksheets/${worksheetId}/submissions`;

// Path of one submission.
const submissionPath = (worksheetId: string, submissionId: string) =>
  `${submissionsPath(worksheetId)}/${submissionId}`;

// Path of the one-time answer endpoint.
const answerPath = (worksheetId: string, questionId: string) =>
  `/api/v1/worksheets/${worksheetId}/questions/${questionId}/answer`;

// Start one submission. Return the header body.
async function startSubmission(token: string, worksheetId: string) {
  const res = await app.request(
    authRequest(submissionsPath(worksheetId), "POST", token),
    undefined,
    env,
  );
  expect(
    res.status,
    "POST /worksheets/{id}/submissions must start the submission",
  ).toBe(201);
  return res.json<SubmissionHeader>();
}

// Answer one question of one submission through the answer route.
async function answerQuestion(
  token: string,
  worksheetId: string,
  questionId: string,
  body: unknown,
) {
  return app.request(
    authRequest(answerPath(worksheetId, questionId), "POST", token, body),
    undefined,
    env,
  );
}

// Return the ids of the options with the given labels.
function optionIds(question: Question, ...labels: string[]) {
  return labels.map((label) => {
    const option = question.options.find((row) => row.label === label);
    if (!option) {
      throw new Error(`Question ${question.id} has no option ${label}`);
    }
    return option.id;
  });
}

// Return the id of the answer slot with the given index.
function slotId(question: Question, slotIndex: number) {
  const slot = question.answerSlots.find((row) => row.slotIndex === slotIndex);
  if (!slot) {
    throw new Error(`Question ${question.id} has no slot ${slotIndex}`);
  }
  return slot.id;
}

// Find one question of a result view by question id.
function viewQuestion(view: ResultView, questionId: string) {
  const question = view.questions.find((row) => row.questionId === questionId);
  if (!question) {
    throw new Error(`The view has no question ${questionId}`);
  }
  return question;
}

// Build one worksheet that holds one question of each type.
async function createQuiz() {
  const owner = await signUp();
  const learner = await signUp();
  const worksheet = await createWorksheet(owner.token, "Quiz worksheet");
  const single = await createQuestion(owner.token, worksheet.id, {
    position: 1,
    questionType: "single_choice",
    promptText: "Pick the even number",
    options: [
      { label: "1", position: 1, isCorrect: false },
      { label: "2", position: 2, isCorrect: true },
      { label: "3", position: 3, isCorrect: false },
    ],
  });
  const multiple = await createQuestion(owner.token, worksheet.id, {
    position: 2,
    questionType: "multiple_choice",
    promptText: "Pick the prime numbers",
    options: [
      { label: "2", position: 1, isCorrect: true },
      { label: "4", position: 2, isCorrect: false },
      { label: "5", position: 3, isCorrect: true },
    ],
  });
  const short = await createQuestion(owner.token, worksheet.id, {
    position: 3,
    questionType: "short_text",
    promptText: "Name the capital of France",
    answerSlots: [{ slotIndex: 1, slotLabel: "City", expectedAnswer: "Paris" }],
  });
  const multi = await createQuestion(owner.token, worksheet.id, {
    position: 4,
    questionType: "multi_text",
    promptText: "Name two rivers",
    answerSlots: [
      { slotIndex: 1, expectedAnswer: "Nile" },
      { slotIndex: 2, expectedAnswer: "Amazon" },
    ],
  });
  return { owner, learner, worksheet, single, multiple, short, multi };
}

// Build the quiz and start the submission of the learner.
async function createStartedQuiz() {
  const quiz = await createQuiz();
  const submission = await startSubmission(quiz.learner.token, quiz.worksheet.id);
  return { ...quiz, submission };
}

// Build one worksheet with one short text question and a started
// submission. The expected answer is "Paris".
async function createStartedTextWorksheet() {
  const owner = await signUp();
  const learner = await signUp();
  const worksheet = await createWorksheet(owner.token, "Text worksheet");
  const question = await createTextQuestion(owner.token, worksheet.id, 1, "Paris");
  const submission = await startSubmission(learner.token, worksheet.id);
  return { owner, learner, worksheet, question, submission };
}

// Build one worksheet with the given number of short text questions.
async function createBulkWorksheet(token: string, count: number) {
  const worksheet = await createWorksheet(token, "Bulk worksheet");
  const questions: Question[] = [];
  for (let position = 1; position <= count; position++) {
    questions.push(
      await createTextQuestion(token, worksheet.id, position, `Answer ${position}`),
    );
  }
  return { worksheet, questions };
}

describe("submissions", () => {
  test("rejects unauthenticated requests with 401", async () => {
    const requests: Array<[string, string, unknown]> = [
      ["POST", "/api/v1/worksheets/some-id/submissions", undefined],
      ["GET", "/api/v1/worksheets/some-id/submissions", undefined],
      ["GET", "/api/v1/worksheets/some-id/submissions/some-id", undefined],
      [
        "POST",
        "/api/v1/worksheets/some-id/questions/some-id/answer",
        { optionIds: ["option-id"] },
      ],
    ];

    for (const [method, path, body] of requests) {
      const res = await app.request(jsonRequest(path, method, body), undefined, env);
      expect(res.status, `${method} ${path}`).toBe(401);
      // Every error body is JSON, so a client can always parse it.
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(await res.json()).toEqual({ error: "Unauthorized" });
    }
  });

  test("starts a new submission for an authenticated user", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "My worksheet");

    const res = await app.request(
      authRequest(submissionsPath(worksheet.id), "POST", learner.token),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<SubmissionHeader>();
    expect(body.id).toBeTruthy();
    expect(body.worksheetId).toBe(worksheet.id);
    expect(body.userId).toBe(learner.userId);
    expect(body.status).toBe("in_progress");
    expect(body.createdAt).toBeTruthy();
    expect(body.updatedAt).toBeTruthy();
    expect(body.submittedAt).toBeNull();
    expect(body.gradedAt).toBeNull();
  });

  test("returns the existing header on a repeated start", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "My worksheet");

    const first = await app.request(
      authRequest(submissionsPath(worksheet.id), "POST", learner.token),
      undefined,
      env,
    );
    expect(first.status).toBe(201);
    const firstBody = await first.json<SubmissionHeader>();

    const second = await app.request(
      authRequest(submissionsPath(worksheet.id), "POST", learner.token),
      undefined,
      env,
    );

    // The unique pair (worksheet_id, user_id) guards a double click.
    expect(second.status).toBe(200);
    const secondBody = await second.json<SubmissionHeader>();
    expect(secondBody.id).toBe(firstBody.id);
    expect(secondBody.status).toBe("in_progress");
  });

  test("lets the worksheet owner start a submission", async () => {
    const owner = await signUp();
    const worksheet = await createWorksheet(owner.token, "My worksheet");

    const res = await app.request(
      authRequest(submissionsPath(worksheet.id), "POST", owner.token),
      undefined,
      env,
    );

    // Any authenticated user starts a submission. This includes the
    // worksheet owner.
    expect(res.status).toBe(201);
    const body = await res.json<SubmissionHeader>();
    expect(body.userId).toBe(owner.userId);
  });

  test("rejects a start for a missing worksheet with 404", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest(submissionsPath("no-such-worksheet"), "POST", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
    // Every error body is JSON, so a client can always parse it.
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ error: "Worksheet not found" });
  });

  test("answers 404 on every endpoint of a soft-deleted worksheet", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "To delete");
    const question = await createTextQuestion(owner.token, worksheet.id, 1, "Paris");
    const submission = await startSubmission(learner.token, worksheet.id);

    const deleteRes = await app.request(
      authRequest(`/api/v1/worksheets/${worksheet.id}`, "DELETE", owner.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const requests: Array<[string, string, unknown]> = [
      ["POST", submissionsPath(worksheet.id), undefined],
      ["GET", submissionsPath(worksheet.id), undefined],
      ["GET", submissionPath(worksheet.id, submission.id), undefined],
      [
        "POST",
        answerPath(worksheet.id, question.id),
        { answers: [{ slotId: slotId(question, 1), answerText: "Paris" }] },
      ],
    ];

    // A soft-deleted worksheet hides every submission endpoint.
    for (const [method, path, body] of requests) {
      const res = await app.request(
        authRequest(path, method, learner.token, body),
        undefined,
        env,
      );
      expect(res.status, `${method} ${path}`).toBe(404);
      expect(await res.json()).toEqual({ error: "Worksheet not found" });
    }
  });

  test("lists all submissions for the worksheet owner", async () => {
    const owner = await signUp();
    const learner1 = await signUp();
    const learner2 = await signUp();
    const worksheet = await createWorksheet(owner.token, "Listed worksheet");
    const first = await startSubmission(learner1.token, worksheet.id);
    const second = await startSubmission(learner2.token, worksheet.id);

    const res = await app.request(
      authRequest(submissionsPath(worksheet.id), "GET", owner.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<{
      submissions: SubmissionHeader[];
      page: number;
      limit: number;
      total: number;
    }>();
    expect(body.page).toBe(1);
    expect(body.limit).toBe(10);
    expect(body.total).toBe(2);
    // The default order is desc by creation date. The rowid breaks
    // the tie of one second.
    expect(body.submissions.map((row) => row.id)).toEqual([second.id, first.id]);

    const ascRes = await app.request(
      authRequest(`${submissionsPath(worksheet.id)}?order=asc`, "GET", owner.token),
      undefined,
      env,
    );
    const ascBody = await ascRes.json<{ submissions: SubmissionHeader[] }>();
    expect(ascBody.submissions.map((row) => row.id)).toEqual([first.id, second.id]);
  });

  test("lists only the own submissions for another user", async () => {
    const owner = await signUp();
    const learner1 = await signUp();
    const learner2 = await signUp();
    const outsider = await signUp();
    const worksheet = await createWorksheet(owner.token, "Listed worksheet");
    await startSubmission(learner1.token, worksheet.id);
    await startSubmission(learner2.token, worksheet.id);

    const res = await app.request(
      authRequest(submissionsPath(worksheet.id), "GET", learner1.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<{ submissions: SubmissionHeader[]; total: number }>();
    // One attempt per worksheet. The user sees the own single row only.
    expect(body.submissions).toHaveLength(1);
    expect(body.submissions[0].userId).toBe(learner1.userId);
    expect(body.total).toBe(1);

    const outsiderRes = await app.request(
      authRequest(submissionsPath(worksheet.id), "GET", outsider.token),
      undefined,
      env,
    );
    const outsiderBody = await outsiderRes.json<{
      submissions: SubmissionHeader[];
      total: number;
    }>();
    expect(outsiderBody.submissions).toEqual([]);
    expect(outsiderBody.total).toBe(0);
  });

  test("applies page and limit to the list", async () => {
    const owner = await signUp();
    const learner1 = await signUp();
    const learner2 = await signUp();
    const learner3 = await signUp();
    const worksheet = await createWorksheet(owner.token, "Listed worksheet");
    await startSubmission(learner1.token, worksheet.id);
    await startSubmission(learner2.token, worksheet.id);
    await startSubmission(learner3.token, worksheet.id);

    const firstPage = await app.request(
      authRequest(
        `${submissionsPath(worksheet.id)}?page=1&limit=2`,
        "GET",
        owner.token,
      ),
      undefined,
      env,
    );

    expect(firstPage.status).toBe(200);
    const firstBody = await firstPage.json<{
      submissions: SubmissionHeader[];
      page: number;
      limit: number;
      total: number;
    }>();
    expect(firstBody.submissions).toHaveLength(2);
    expect(firstBody.page).toBe(1);
    expect(firstBody.limit).toBe(2);
    expect(firstBody.total).toBe(3);

    const secondPage = await app.request(
      authRequest(
        `${submissionsPath(worksheet.id)}?page=2&limit=2`,
        "GET",
        owner.token,
      ),
      undefined,
      env,
    );
    const secondBody = await secondPage.json<{
      submissions: SubmissionHeader[];
      total: number;
    }>();
    expect(secondBody.submissions).toHaveLength(1);
    expect(secondBody.total).toBe(3);
  });

  test("returns the result view to the learner and the owner", async () => {
    const f = await createStartedQuiz();

    const learnerRes = await app.request(
      authRequest(submissionPath(f.worksheet.id, f.submission.id), "GET", f.learner.token),
      undefined,
      env,
    );

    expect(learnerRes.status).toBe(200);
    const view = await learnerRes.json<ResultView>();
    expect(view.id).toBe(f.submission.id);
    expect(view.status).toBe("in_progress");
    expect(view.submittedAt).toBeNull();
    expect(view.gradedAt).toBeNull();
    // No answer exists yet. The counts are zero and all questions.
    expect(view.correctCount).toBe(0);
    expect(view.questionCount).toBe(4);
    expect(view).not.toHaveProperty("totalScore");

    // A question appears when it is active. The answers stay empty.
    expect(view.questions.map((question) => question.questionId)).toEqual([
      f.single.id,
      f.multiple.id,
      f.short.id,
      f.multi.id,
    ]);
    const single = viewQuestion(view, f.single.id);
    expect(single.position).toBe(1);
    expect(single.questionType).toBe("single_choice");
    expect(single.promptText).toBe("Pick the even number");
    expect(single.promptImageUrl).toBeNull();
    expect(single).not.toHaveProperty("points");
    expect(single.selectedOptionIds).toEqual([]);
    expect(single.selectedOptions).toEqual([]);
    expect(single.answers).toEqual([]);
    expect(single).not.toHaveProperty("scoreAwarded");
    expect(single.isCorrect).toBeNull();
    // The expected answers stay in the questions endpoints.
    expect(single).not.toHaveProperty("options");
    expect(single).not.toHaveProperty("answerSlots");

    const ownerRes = await app.request(
      authRequest(submissionPath(f.worksheet.id, f.submission.id), "GET", f.owner.token),
      undefined,
      env,
    );

    // The view has one shape for both readers.
    expect(ownerRes.status).toBe(200);
    expect(await ownerRes.json<ResultView>()).toEqual(view);
  });

  test("hides the result view from a third user with 404", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const third = await signUp();
    const worksheet = await createWorksheet(owner.token, "My worksheet");
    const submission = await startSubmission(learner.token, worksheet.id);

    const res = await app.request(
      authRequest(submissionPath(worksheet.id, submission.id), "GET", third.token),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Submission not found" });
  });

  test("rejects a result view for a foreign worksheet id with 404", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const first = await createWorksheet(owner.token, "First worksheet");
    const second = await createWorksheet(owner.token, "Second worksheet");
    const submission = await startSubmission(learner.token, first.id);

    const res = await app.request(
      authRequest(submissionPath(second.id, submission.id), "GET", learner.token),
      undefined,
      env,
    );

    // The submission must belong to the worksheet of the path.
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Submission not found" });
  });

  test("keeps a soft-deleted question with a submission in the view", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "My worksheet");
    const active = await createTextQuestion(owner.token, worksheet.id, 1, "Paris");
    const answered = await createTextQuestion(owner.token, worksheet.id, 2, "London");
    const untouched = await createTextQuestion(owner.token, worksheet.id, 3, "Berlin");
    const submission = await startSubmission(learner.token, worksheet.id);

    const saveRes = await answerQuestion(
      learner.token,
      worksheet.id,
      answered.id,
      { answers: [{ slotId: slotId(answered, 1), answerText: "London" }] },
    );
    expect(saveRes.status).toBe(201);

    // Soft delete the answered question and one without a submission.
    for (const question of [answered, untouched]) {
      const deleteRes = await app.request(
        authRequest(
          `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
          "DELETE",
          owner.token,
        ),
        undefined,
        env,
      );
      expect(deleteRes.status).toBe(204);
    }

    const res = await app.request(
      authRequest(submissionPath(worksheet.id, submission.id), "GET", learner.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const view = await res.json<ResultView>();
    // A question appears when it is active or holds a submission row.
    expect(view.questions.map((question) => question.questionId)).toEqual([
      active.id,
      answered.id,
    ]);
    const answeredView = viewQuestion(view, answered.id);
    expect(answeredView.answers[0].answerText).toBe("London");
  });

  test("keeps a soft-deleted selected option label in the result view", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "My worksheet");
    const question = await createQuestion(owner.token, worksheet.id, {
      position: 1,
      questionType: "single_choice",
      promptText: "Pick the blue option",
      options: [
        { label: "Red choice", position: 1, isCorrect: false },
        { label: "Blue choice", position: 2, isCorrect: true },
        { label: "Green choice", position: 3, isCorrect: false },
      ],
    });
    const submission = await startSubmission(learner.token, worksheet.id);
    const option = question.options[2];

    const saveRes = await answerQuestion(
      learner.token,
      worksheet.id,
      question.id,
      { optionIds: [option.id] },
    );
    expect(saveRes.status).toBe(201);

    const deleteRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}/options/${option.id}`,
        "DELETE",
        owner.token,
      ),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const res = await app.request(
      authRequest(submissionPath(worksheet.id, submission.id), "GET", learner.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const view = await res.json<ResultView>();
    const row = viewQuestion(view, question.id);
    // The selected option keeps its id and label after the delete.
    expect(row.selectedOptionIds).toEqual([option.id]);
    expect(row.selectedOptions).toEqual([
      { id: option.id, label: "Green choice" },
    ]);
  });

  test("updates a question after an answer without a points lock", async () => {
    const f = await createStartedTextWorksheet();

    const saveRes = await answerQuestion(
      f.learner.token,
      f.worksheet.id,
      f.question.id,
      { answers: [{ slotId: slotId(f.question, 1), answerText: "Paris" }] },
    );
    expect(saveRes.status).toBe(201);

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${f.worksheet.id}/questions/${f.question.id}`,
        "PATCH",
        f.owner.token,
        { promptText: "Updated after answer", points: 5 },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Question>();
    expect(body.promptText).toBe("Updated after answer");
    expect(body).not.toHaveProperty("points");
  });

  test("documents the submission paths in the OpenAPI spec", async () => {
    const res = await app.request(jsonRequest("/api/openapi.json", "GET"), undefined, env);

    expect(res.status).toBe(200);
    const spec = await res.json<{
      paths: Record<string, Record<string, { tags?: string[] }>>;
      tags: Array<{ name: string }>;
    }>();

    expect(Object.keys(spec.paths)).toEqual(
      expect.arrayContaining([
        "/api/v1/worksheets/{worksheetId}/submissions",
        "/api/v1/worksheets/{worksheetId}/submissions/{id}",
        "/api/v1/worksheets/{worksheetId}/questions/{questionId}/answer",
      ]),
    );
    const collection = spec.paths["/api/v1/worksheets/{worksheetId}/submissions"];
    expect(Object.keys(collection)).toEqual(expect.arrayContaining(["get", "post"]));
    expect(collection.get.tags).toEqual(["submissions"]);
    expect(spec.tags.map((tag) => tag.name)).toContain("submissions");
  });
});
