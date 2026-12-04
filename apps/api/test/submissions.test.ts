import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

/**
 * Tests for the submission endpoints of issue #14. One learner holds
 * one submission per worksheet: start, list, result view, per-question
 * save, and final submit with auto-grading.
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
  points: number;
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
  points: number;
  selectedOptionIds: string[];
  answers: ViewAnswer[];
  scoreAwarded: number | null;
  isCorrect: boolean | null;
};

// Shape of the result view response.
type ResultView = SubmissionHeader & {
  totalScore: number | null;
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
// answer and one point.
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
    points: 1,
    answerSlots: [{ slotIndex: 1, slotLabel: "Answer", expectedAnswer }],
  });
}

// Path of the submission collection of one worksheet.
const submissionsPath = (worksheetId: string) =>
  `/api/v1/worksheets/${worksheetId}/submissions`;

// Path of one submission.
const submissionPath = (worksheetId: string, submissionId: string) =>
  `${submissionsPath(worksheetId)}/${submissionId}`;

// Path of the answer save of one question.
const savePath = (
  worksheetId: string,
  submissionId: string,
  questionId: string,
) =>
  `${submissionPath(worksheetId, submissionId)}/questions/${questionId}`;

// Path of the final submit.
const submitPath = (worksheetId: string, submissionId: string) =>
  `${submissionPath(worksheetId, submissionId)}/submit`;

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

// Save the answer of one question of one submission.
async function saveAnswer(
  token: string,
  worksheetId: string,
  submissionId: string,
  questionId: string,
  body: unknown,
) {
  return app.request(
    authRequest(savePath(worksheetId, submissionId, questionId), "POST", token, body),
    undefined,
    env,
  );
}

// Submit the whole worksheet of one submission.
async function submitWorksheet(
  token: string,
  worksheetId: string,
  submissionId: string,
  questions: unknown[],
) {
  return app.request(
    authRequest(submitPath(worksheetId, submissionId), "POST", token, {
      questions,
    }),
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
    points: 2,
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
    points: 3,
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
    points: 1,
    answerSlots: [{ slotIndex: 1, slotLabel: "City", expectedAnswer: "Paris" }],
  });
  const multi = await createQuestion(owner.token, worksheet.id, {
    position: 4,
    questionType: "multi_text",
    promptText: "Name two rivers",
    points: 2,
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
        "/api/v1/worksheets/some-id/submissions/some-id/questions/some-id",
        { optionIds: ["option-id"] },
      ],
      [
        "POST",
        "/api/v1/worksheets/some-id/submissions/some-id/submit",
        { questions: [] },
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
        savePath(worksheet.id, submission.id, question.id),
        { answers: [{ slotId: slotId(question, 1), answerText: "Paris" }] },
      ],
      ["POST", submitPath(worksheet.id, submission.id), { questions: [] }],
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
    // No grade exists yet. The total stays null.
    expect(view.totalScore).toBeNull();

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
    expect(single.points).toBe(2);
    expect(single.selectedOptionIds).toEqual([]);
    expect(single.answers).toEqual([]);
    expect(single.scoreAwarded).toBeNull();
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

    const saveRes = await saveAnswer(
      learner.token,
      worksheet.id,
      submission.id,
      answered.id,
      { answers: [{ slotId: slotId(answered, 1), answerText: "London" }] },
    );
    expect(saveRes.status).toBe(200);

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

  test("saves the answers of all four question types", async () => {
    const f = await createStartedQuiz();

    const singleRes = await saveAnswer(
      f.learner.token,
      f.worksheet.id,
      f.submission.id,
      f.single.id,
      { optionIds: optionIds(f.single, "2") },
    );
    expect(singleRes.status).toBe(200);
    const singleBody = await singleRes.json<ViewQuestion>();
    expect(singleBody.questionId).toBe(f.single.id);
    expect(singleBody.selectedOptionIds).toEqual(optionIds(f.single, "2"));
    expect(singleBody.answers).toEqual([]);
    // The save writes no grades.
    expect(singleBody.scoreAwarded).toBeNull();
    expect(singleBody.isCorrect).toBeNull();

    const multipleRes = await saveAnswer(
      f.learner.token,
      f.worksheet.id,
      f.submission.id,
      f.multiple.id,
      { optionIds: optionIds(f.multiple, "2", "5") },
    );
    expect(multipleRes.status).toBe(200);
    const multipleBody = await multipleRes.json<ViewQuestion>();
    expect([...multipleBody.selectedOptionIds].sort()).toEqual(
      optionIds(f.multiple, "2", "5").sort(),
    );

    const shortRes = await saveAnswer(
      f.learner.token,
      f.worksheet.id,
      f.submission.id,
      f.short.id,
      { answers: [{ slotId: slotId(f.short, 1), answerText: "Paris" }] },
    );
    expect(shortRes.status).toBe(200);
    const shortBody = await shortRes.json<ViewQuestion>();
    expect(shortBody.selectedOptionIds).toEqual([]);
    expect(shortBody.answers[0].slotId).toBe(slotId(f.short, 1));
    expect(shortBody.answers[0].answerText).toBe("Paris");

    const multiRes = await saveAnswer(
      f.learner.token,
      f.worksheet.id,
      f.submission.id,
      f.multi.id,
      {
        answers: [
          { slotId: slotId(f.multi, 1), answerText: "Nile" },
          { slotId: slotId(f.multi, 2), answerText: "Amazon" },
        ],
      },
    );
    expect(multiRes.status).toBe(200);
    const multiBody = await multiRes.json<ViewQuestion>();
    expect(multiBody.answers).toHaveLength(2);
  });

  test("updates the answer on a repeated save", async () => {
    const f = await createStartedQuiz();

    const firstSave = await saveAnswer(
      f.learner.token,
      f.worksheet.id,
      f.submission.id,
      f.single.id,
      { optionIds: optionIds(f.single, "1") },
    );
    expect(firstSave.status).toBe(200);

    const secondSave = await saveAnswer(
      f.learner.token,
      f.worksheet.id,
      f.submission.id,
      f.single.id,
      { optionIds: optionIds(f.single, "2") },
    );
    expect(secondSave.status).toBe(200);
    const secondBody = await secondSave.json<ViewQuestion>();
    expect(secondBody.selectedOptionIds).toEqual(optionIds(f.single, "2"));

    const firstText = await saveAnswer(
      f.learner.token,
      f.worksheet.id,
      f.submission.id,
      f.short.id,
      { answers: [{ slotId: slotId(f.short, 1), answerText: "Lyon" }] },
    );
    expect(firstText.status).toBe(200);

    const secondText = await saveAnswer(
      f.learner.token,
      f.worksheet.id,
      f.submission.id,
      f.short.id,
      { answers: [{ slotId: slotId(f.short, 1), answerText: "Marseille" }] },
    );
    expect(secondText.status).toBe(200);

    const viewRes = await app.request(
      authRequest(submissionPath(f.worksheet.id, f.submission.id), "GET", f.learner.token),
      undefined,
      env,
    );
    const view = await viewRes.json<ResultView>();

    // The repeated save replaces the old rows. It adds none.
    expect(viewQuestion(view, f.single.id).selectedOptionIds).toEqual(
      optionIds(f.single, "2"),
    );
    const shortAnswers = viewQuestion(view, f.short.id).answers;
    expect(shortAnswers).toHaveLength(1);
    expect(shortAnswers[0].answerText).toBe("Marseille");
  });

  test("keeps both parallel saves of one question consistent", async () => {
    const f = await createStartedTextWorksheet();
    const slot = slotId(f.question, 1);

    const [firstRes, secondRes] = await Promise.all([
      saveAnswer(
        f.learner.token,
        f.worksheet.id,
        f.submission.id,
        f.question.id,
        { answers: [{ slotId: slot, answerText: "Paris" }] },
      ),
      saveAnswer(
        f.learner.token,
        f.worksheet.id,
        f.submission.id,
        f.question.id,
        { answers: [{ slotId: slot, answerText: "Lyon" }] },
      ),
    ]);

    // The deletes run inside the batch. The second save replaces the
    // first one, and both requests get 200.
    expect(firstRes.status).toBe(200);
    expect(secondRes.status).toBe(200);

    const viewRes = await app.request(
      authRequest(submissionPath(f.worksheet.id, f.submission.id), "GET", f.learner.token),
      undefined,
      env,
    );
    const view = await viewRes.json<ResultView>();
    // Whichever save ran last, one answer row stays.
    const answers = viewQuestion(view, f.question.id).answers;
    expect(answers).toHaveLength(1);
    expect(["Paris", "Lyon"]).toContain(answers[0].answerText);
  });

  test("orders the save response like the result view", async () => {
    const f = await createStartedQuiz();

    // The request order differs from the view order on purpose.
    const choiceRes = await saveAnswer(
      f.learner.token,
      f.worksheet.id,
      f.submission.id,
      f.multiple.id,
      { optionIds: optionIds(f.multiple, "5", "2") },
    );
    expect(choiceRes.status).toBe(200);
    // The options come ordered by position, like the view.
    const choiceBody = await choiceRes.json<ViewQuestion>();
    expect(choiceBody.selectedOptionIds).toEqual(optionIds(f.multiple, "2", "5"));

    const textRes = await saveAnswer(
      f.learner.token,
      f.worksheet.id,
      f.submission.id,
      f.multi.id,
      {
        answers: [
          { slotId: slotId(f.multi, 2), answerText: "Amazon" },
          { slotId: slotId(f.multi, 1), answerText: "Nile" },
        ],
      },
    );
    expect(textRes.status).toBe(200);
    // The answers come ordered by slot index, like the view.
    const textBody = await textRes.json<ViewQuestion>();
    expect(textBody.answers.map((answer) => answer.slotId)).toEqual([
      slotId(f.multi, 1),
      slotId(f.multi, 2),
    ]);

    // The view of the same submission holds the same order.
    const viewRes = await app.request(
      authRequest(submissionPath(f.worksheet.id, f.submission.id), "GET", f.learner.token),
      undefined,
      env,
    );
    const view = await viewRes.json<ResultView>();
    expect(viewQuestion(view, f.multiple.id).selectedOptionIds).toEqual(
      choiceBody.selectedOptionIds,
    );
    expect(viewQuestion(view, f.multi.id).answers).toEqual(textBody.answers);
  });

  test("rejects a save with foreign option or slot ids", async () => {
    const f = await createStartedQuiz();

    const cases = [
      // An option of another question.
      { questionId: f.single.id, body: { optionIds: optionIds(f.multiple, "2") } },
      // An unknown option id.
      { questionId: f.single.id, body: { optionIds: [crypto.randomUUID()] } },
      // A slot of another question.
      {
        questionId: f.short.id,
        body: { answers: [{ slotId: slotId(f.multi, 1), answerText: "Nile" }] },
      },
      // An unknown slot id.
      {
        questionId: f.short.id,
        body: { answers: [{ slotId: crypto.randomUUID(), answerText: "Nile" }] },
      },
    ];

    for (const { questionId, body } of cases) {
      const res = await saveAnswer(
        f.learner.token,
        f.worksheet.id,
        f.submission.id,
        questionId,
        body,
      );
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  test("rejects a save with a wrong number of options", async () => {
    const f = await createStartedQuiz();

    const cases = [
      // single_choice submits exactly one option.
      { questionId: f.single.id, body: { optionIds: optionIds(f.single, "1", "2") } },
      { questionId: f.single.id, body: { optionIds: [] } },
      // multiple_choice submits one or more options.
      { questionId: f.multiple.id, body: { optionIds: [] } },
    ];

    for (const { questionId, body } of cases) {
      const res = await saveAnswer(
        f.learner.token,
        f.worksheet.id,
        f.submission.id,
        questionId,
        body,
      );
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  test("rejects a save with wrong keys for the question type", async () => {
    const f = await createStartedQuiz();

    const cases = [
      // A choice question takes optionIds.
      {
        questionId: f.single.id,
        body: { answers: [{ slotId: slotId(f.short, 1), answerText: "Paris" }] },
      },
      // A text question takes answers.
      { questionId: f.short.id, body: { optionIds: optionIds(f.single, "2") } },
    ];

    for (const { questionId, body } of cases) {
      const res = await saveAnswer(
        f.learner.token,
        f.worksheet.id,
        f.submission.id,
        questionId,
        body,
      );
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  test("rejects a text save without a non-empty answer", async () => {
    const f = await createStartedQuiz();

    const cases = [
      // A text save holds at least one answer entry.
      { body: { answers: [] } },
      // The answer text is never empty.
      { body: { answers: [{ slotId: slotId(f.short, 1), answerText: "" }] } },
    ];

    for (const { body } of cases) {
      const res = await saveAnswer(
        f.learner.token,
        f.worksheet.id,
        f.submission.id,
        f.short.id,
        body,
      );
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  test("rejects an oversized answer text with 400", async () => {
    const f = await createStartedTextWorksheet();
    const slot = slotId(f.question, 1);

    const saveRes = await saveAnswer(
      f.learner.token,
      f.worksheet.id,
      f.submission.id,
      f.question.id,
      // One character above the limit.
      { answers: [{ slotId: slot, answerText: "x".repeat(2001) }] },
    );
    // The length limit answers with 400, not with a database error.
    expect(saveRes.status).toBe(400);

    const submitRes = await submitWorksheet(f.learner.token, f.worksheet.id, f.submission.id, [
      {
        questionId: f.question.id,
        answers: [{ slotId: slot, answerText: "x".repeat(2001) }],
      },
    ]);
    expect(submitRes.status).toBe(400);
  });

  test("saves an answer text at the length limit", async () => {
    const f = await createStartedTextWorksheet();

    const res = await saveAnswer(
      f.learner.token,
      f.worksheet.id,
      f.submission.id,
      f.question.id,
      { answers: [{ slotId: slotId(f.question, 1), answerText: "x".repeat(2000) }] },
    );

    // The limit itself stays writable.
    expect(res.status).toBe(200);
    const body = await res.json<ViewQuestion>();
    expect(body.answers[0].answerText).toHaveLength(2000);
  });

  test("rejects a save into a missing or foreign submission with 404", async () => {
    const f = await createStartedQuiz();
    const other = await signUp();
    const body = { optionIds: optionIds(f.single, "2") };

    // Only the learner of the header saves answers. This hides the
    // header from the worksheet owner too.
    const otherRes = await saveAnswer(
      other.token,
      f.worksheet.id,
      f.submission.id,
      f.single.id,
      body,
    );
    expect(otherRes.status).toBe(404);
    expect(await otherRes.json()).toEqual({ error: "Submission not found" });

    const ownerRes = await saveAnswer(
      f.owner.token,
      f.worksheet.id,
      f.submission.id,
      f.single.id,
      body,
    );
    expect(ownerRes.status).toBe(404);
    expect(await ownerRes.json()).toEqual({ error: "Submission not found" });

    const missingRes = await saveAnswer(
      f.learner.token,
      f.worksheet.id,
      "no-such-submission",
      f.single.id,
      body,
    );
    expect(missingRes.status).toBe(404);
    expect(await missingRes.json()).toEqual({ error: "Submission not found" });
  });

  test("rejects a save for a missing, soft-deleted, or foreign question with 404", async () => {
    const f = await createStartedQuiz();
    const otherWorksheet = await createWorksheet(f.owner.token, "Other worksheet");
    const foreign = await createTextQuestion(f.owner.token, otherWorksheet.id, 1, "Berlin");

    // Soft delete one quiz question.
    const deleteRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${f.worksheet.id}/questions/${f.short.id}`,
        "DELETE",
        f.owner.token,
      ),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const body = { answers: [{ slotId: slotId(f.short, 1), answerText: "Paris" }] };
    const ids = [
      // An unknown question id.
      crypto.randomUUID(),
      // A soft-deleted question of the worksheet.
      f.short.id,
      // An active question of another worksheet.
      foreign.id,
    ];

    for (const questionId of ids) {
      const res = await saveAnswer(
        f.learner.token,
        f.worksheet.id,
        f.submission.id,
        questionId,
        body,
      );
      expect(res.status, questionId).toBe(404);
      expect(await res.json()).toEqual({ error: "Question not found" });
    }
  });

  test("rejects a save after the final submit with 400", async () => {
    const f = await createStartedTextWorksheet();
    const answers = [{ slotId: slotId(f.question, 1), answerText: "Paris" }];

    const submitRes = await submitWorksheet(f.learner.token, f.worksheet.id, f.submission.id, [
      { questionId: f.question.id, answers },
    ]);
    expect(submitRes.status).toBe(200);

    const res = await saveAnswer(
      f.learner.token,
      f.worksheet.id,
      f.submission.id,
      f.question.id,
      { answers },
    );

    // The answers freeze after the final submit.
    expect(res.status).toBe(400);
  });

  test("locks the points of a question after a save", async () => {
    const f = await createStartedTextWorksheet();

    const saveRes = await saveAnswer(
      f.learner.token,
      f.worksheet.id,
      f.submission.id,
      f.question.id,
      { answers: [{ slotId: slotId(f.question, 1), answerText: "Paris" }] },
    );
    expect(saveRes.status).toBe(200);

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${f.worksheet.id}/questions/${f.question.id}`,
        "PATCH",
        f.owner.token,
        { points: 5 },
      ),
      undefined,
      env,
    );

    // One submission row makes the points read-only.
    expect(res.status).toBe(400);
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
        "/api/v1/worksheets/{worksheetId}/submissions/{id}/submit",
        "/api/v1/worksheets/{worksheetId}/submissions/{id}/questions/{questionId}",
      ]),
    );
    const collection = spec.paths["/api/v1/worksheets/{worksheetId}/submissions"];
    expect(Object.keys(collection)).toEqual(expect.arrayContaining(["get", "post"]));
    expect(collection.get.tags).toEqual(["submissions"]);
    expect(spec.tags.map((tag) => tag.name)).toContain("submissions");
  });
});

describe("final submit", () => {
  test("submits and grades the answers of all four question types", async () => {
    const f = await createStartedQuiz();

    const res = await submitWorksheet(f.learner.token, f.worksheet.id, f.submission.id, [
      { questionId: f.single.id, optionIds: optionIds(f.single, "2") },
      { questionId: f.multiple.id, optionIds: optionIds(f.multiple, "2", "5") },
      {
        questionId: f.short.id,
        answers: [{ slotId: slotId(f.short, 1), answerText: "  paris  " }],
      },
      {
        questionId: f.multi.id,
        answers: [
          { slotId: slotId(f.multi, 1), answerText: "Nile" },
          { slotId: slotId(f.multi, 2), answerText: "Amazon" },
        ],
      },
    ]);

    expect(res.status).toBe(200);
    const view = await res.json<ResultView>();
    expect(view.status).toBe("graded");
    expect(view.submittedAt).toBeTruthy();
    expect(view.gradedAt).toBeTruthy();
    // 2 + 3 + 1 + 2. The text comparison trims and ignores the case.
    expect(view.totalScore).toBe(8);

    const single = viewQuestion(view, f.single.id);
    expect(single.scoreAwarded).toBe(2);
    expect(single.isCorrect).toBe(true);
    expect(single.selectedOptionIds).toEqual(optionIds(f.single, "2"));

    const multiple = viewQuestion(view, f.multiple.id);
    expect(multiple.scoreAwarded).toBe(3);
    expect(multiple.isCorrect).toBe(true);
    expect([...multiple.selectedOptionIds].sort()).toEqual(
      optionIds(f.multiple, "2", "5").sort(),
    );

    const short = viewQuestion(view, f.short.id);
    expect(short.scoreAwarded).toBe(1);
    expect(short.isCorrect).toBe(true);
    expect(short.answers[0].isSlotCorrect).toBe(true);
    // The expected answers stay in the questions endpoints.
    expect(short.answers[0]).not.toHaveProperty("expectedAnswer");

    const multi = viewQuestion(view, f.multi.id);
    expect(multi.scoreAwarded).toBe(2);
    expect(multi.isCorrect).toBe(true);
    for (const answer of multi.answers) {
      expect(answer.isSlotCorrect).toBe(true);
    }
  });

  test("awards zero points for wrong answers", async () => {
    const f = await createStartedQuiz();

    const res = await submitWorksheet(f.learner.token, f.worksheet.id, f.submission.id, [
      // The wrong option.
      { questionId: f.single.id, optionIds: optionIds(f.single, "1") },
      // The selected set does not equal the correct set.
      { questionId: f.multiple.id, optionIds: optionIds(f.multiple, "2", "4") },
      // The wrong text.
      {
        questionId: f.short.id,
        answers: [{ slotId: slotId(f.short, 1), answerText: "London" }],
      },
      // One slot stays unanswered. A slot without an answer is not
      // correct.
      {
        questionId: f.multi.id,
        answers: [{ slotId: slotId(f.multi, 1), answerText: "Nile" }],
      },
    ]);

    expect(res.status).toBe(200);
    const view = await res.json<ResultView>();
    expect(view.status).toBe("graded");
    expect(view.gradedAt).toBeTruthy();
    expect(view.totalScore).toBe(0);

    // The scoring is all-or-nothing per question.
    const single = viewQuestion(view, f.single.id);
    expect(single.scoreAwarded).toBe(0);
    expect(single.isCorrect).toBe(false);

    const multiple = viewQuestion(view, f.multiple.id);
    expect(multiple.scoreAwarded).toBe(0);
    expect(multiple.isCorrect).toBe(false);

    const short = viewQuestion(view, f.short.id);
    expect(short.scoreAwarded).toBe(0);
    expect(short.isCorrect).toBe(false);
    expect(short.answers[0].isSlotCorrect).toBe(false);

    const multi = viewQuestion(view, f.multi.id);
    expect(multi.scoreAwarded).toBe(0);
    expect(multi.isCorrect).toBe(false);
    // The answered slot is correct on its own.
    expect(multi.answers).toHaveLength(1);
    expect(multi.answers[0].isSlotCorrect).toBe(true);
  });

  test("grades the saved rows outside the submit array", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Mixed worksheet");
    const text = await createTextQuestion(owner.token, worksheet.id, 1, "Paris");
    const choice = await createQuestion(owner.token, worksheet.id, {
      position: 2,
      questionType: "single_choice",
      promptText: "Pick the even number",
      points: 2,
      options: [
        { label: "1", position: 1, isCorrect: false },
        { label: "2", position: 2, isCorrect: true },
        { label: "3", position: 3, isCorrect: false },
      ],
    });
    const submission = await startSubmission(learner.token, worksheet.id);

    // Save one wrong answer before the submit.
    const saveRes = await saveAnswer(
      learner.token,
      worksheet.id,
      submission.id,
      text.id,
      { answers: [{ slotId: slotId(text, 1), answerText: "Marseille" }] },
    );
    expect(saveRes.status).toBe(200);

    // The submit array holds the other question only.
    const res = await submitWorksheet(learner.token, worksheet.id, submission.id, [
      { questionId: choice.id, optionIds: optionIds(choice, "2") },
    ]);

    expect(res.status).toBe(200);
    const view = await res.json<ResultView>();
    expect(view.status).toBe("graded");
    expect(view.totalScore).toBe(2);

    // The saved row outside the array gets its grade too.
    const savedText = viewQuestion(view, text.id);
    expect(savedText.answers[0].answerText).toBe("Marseille");
    expect(savedText.scoreAwarded).toBe(0);
    expect(savedText.isCorrect).toBe(false);

    const submittedChoice = viewQuestion(view, choice.id);
    expect(submittedChoice.scoreAwarded).toBe(2);
    expect(submittedChoice.isCorrect).toBe(true);
  });

  test("finalizes the saved rows with an empty array", async () => {
    const f = await createStartedTextWorksheet();

    const saveRes = await saveAnswer(
      f.learner.token,
      f.worksheet.id,
      f.submission.id,
      f.question.id,
      { answers: [{ slotId: slotId(f.question, 1), answerText: "Paris" }] },
    );
    expect(saveRes.status).toBe(200);

    // An empty array is valid. It finalizes the saved rows.
    const res = await submitWorksheet(f.learner.token, f.worksheet.id, f.submission.id, []);

    expect(res.status).toBe(200);
    const view = await res.json<ResultView>();
    expect(view.status).toBe("graded");
    expect(view.totalScore).toBe(1);
    const saved = viewQuestion(view, f.question.id);
    expect(saved.scoreAwarded).toBe(1);
    expect(saved.isCorrect).toBe(true);
  });

  test("rejects a repeated final submit with 400", async () => {
    const f = await createStartedTextWorksheet();
    const entry = {
      questionId: f.question.id,
      answers: [{ slotId: slotId(f.question, 1), answerText: "Paris" }],
    };

    const first = await submitWorksheet(f.learner.token, f.worksheet.id, f.submission.id, [
      entry,
    ]);
    expect(first.status).toBe(200);

    const second = await submitWorksheet(f.learner.token, f.worksheet.id, f.submission.id, [
      entry,
    ]);

    // One attempt per worksheet. The status is not in_progress.
    expect(second.status).toBe(400);
  });

  test("lets only one of two parallel submits win", async () => {
    const f = await createStartedTextWorksheet();
    const entry = {
      questionId: f.question.id,
      answers: [{ slotId: slotId(f.question, 1), answerText: "Paris" }],
    };

    const [firstRes, secondRes] = await Promise.all([
      submitWorksheet(f.learner.token, f.worksheet.id, f.submission.id, [entry]),
      submitWorksheet(f.learner.token, f.worksheet.id, f.submission.id, [entry]),
    ]);

    // The guarded header update closes the attempt once. The other
    // submit answers with 400.
    const statuses = [firstRes.status, secondRes.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 400]);

    const winner = firstRes.status === 200 ? firstRes : secondRes;
    const view = await winner.json<ResultView>();
    expect(view.status).toBe("graded");
  });

  test("leaves the status submitted when a slot is not gradable", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Manual worksheet");
    // The second slot has no expected answer. It is not auto-gradable.
    const multi = await createQuestion(owner.token, worksheet.id, {
      position: 1,
      questionType: "multi_text",
      promptText: "Name the river and the lake",
      points: 2,
      answerSlots: [
        { slotIndex: 1, expectedAnswer: "Nile" },
        { slotIndex: 2, expectedAnswer: null },
      ],
    });
    const text = await createTextQuestion(owner.token, worksheet.id, 2, "Paris");
    const submission = await startSubmission(learner.token, worksheet.id);

    const res = await submitWorksheet(learner.token, worksheet.id, submission.id, [
      {
        questionId: multi.id,
        answers: [
          { slotId: slotId(multi, 1), answerText: "Nile" },
          { slotId: slotId(multi, 2), answerText: "Any lake" },
        ],
      },
      {
        questionId: text.id,
        answers: [{ slotId: slotId(text, 1), answerText: "Paris" }],
      },
    ]);

    expect(res.status).toBe(200);
    const view = await res.json<ResultView>();
    expect(view.status).toBe("submitted");
    expect(view.submittedAt).toBeTruthy();
    // The grading is not complete.
    expect(view.gradedAt).toBeNull();
    // The total skips the null score.
    expect(view.totalScore).toBe(1);

    const multiView = viewQuestion(view, multi.id);
    expect(multiView.scoreAwarded).toBeNull();
    expect(multiView.isCorrect).toBeNull();
    // The gradable slot gets its flag. The ungradable slot stays null.
    const answers = multiView.answers;
    expect(answers.find((answer) => answer.slotId === slotId(multi, 1))?.isSlotCorrect).toBe(
      true,
    );
    expect(answers.find((answer) => answer.slotId === slotId(multi, 2))?.isSlotCorrect).toBeNull();

    const textView = viewQuestion(view, text.id);
    expect(textView.scoreAwarded).toBe(1);
    expect(textView.isCorrect).toBe(true);
  });

  test("rejects a submit with invalid question ids", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const worksheet = await createWorksheet(owner.token, "My worksheet");
    const active = await createTextQuestion(owner.token, worksheet.id, 1, "Paris");
    const deleted = await createTextQuestion(owner.token, worksheet.id, 2, "London");
    const otherWorksheet = await createWorksheet(owner.token, "Other worksheet");
    const foreign = await createTextQuestion(owner.token, otherWorksheet.id, 1, "Berlin");
    const submission = await startSubmission(learner.token, worksheet.id);

    const deleteRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${deleted.id}`,
        "DELETE",
        owner.token,
      ),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const invalid = [
      // A question of another worksheet.
      foreign.id,
      // A soft-deleted question of the worksheet.
      deleted.id,
      // An unknown question id.
      "no-such-question",
    ];

    for (const questionId of invalid) {
      const res = await submitWorksheet(learner.token, worksheet.id, submission.id, [
        { questionId, answers: [{ slotId: slotId(active, 1), answerText: "Paris" }] },
      ]);
      expect(res.status, questionId).toBe(400);
    }

    // The rejected submits left the submission open. A valid submit
    // still succeeds.
    const valid = await submitWorksheet(learner.token, worksheet.id, submission.id, [
      {
        questionId: active.id,
        answers: [{ slotId: slotId(active, 1), answerText: "Paris" }],
      },
    ]);
    expect(valid.status).toBe(200);
    const view = await valid.json<ResultView>();
    expect(view.status).toBe("graded");
  });

  test("rejects a submit with a duplicate question id", async () => {
    const f = await createStartedTextWorksheet();
    const entry = {
      questionId: f.question.id,
      answers: [{ slotId: slotId(f.question, 1), answerText: "Paris" }],
    };

    const res = await submitWorksheet(f.learner.token, f.worksheet.id, f.submission.id, [
      entry,
      entry,
    ]);

    expect(res.status).toBe(400);
  });

  test("rejects invalid answer entries inside the submit array", async () => {
    const f = await createStartedQuiz();

    const cases = [
      // single_choice submits exactly one option.
      {
        questions: [
          { questionId: f.single.id, optionIds: optionIds(f.single, "1", "2") },
        ],
      },
      // A slot of another question.
      {
        questions: [
          {
            questionId: f.short.id,
            answers: [{ slotId: slotId(f.multi, 1), answerText: "Nile" }],
          },
        ],
      },
    ];

    for (const body of cases) {
      const res = await submitWorksheet(
        f.learner.token,
        f.worksheet.id,
        f.submission.id,
        body.questions,
      );
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  test("rejects a submit with more than 50 entries", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const { worksheet, questions } = await createBulkWorksheet(owner.token, 50);
    const submission = await startSubmission(learner.token, worksheet.id);

    const entries = questions.map((question) => ({
      questionId: question.id,
      answers: [
        { slotId: slotId(question, 1), answerText: `Answer ${question.position}` },
      ],
    }));

    const res = await submitWorksheet(learner.token, worksheet.id, submission.id, [
      ...entries,
      // One entry above the limit of 50.
      entries[0],
    ]);

    expect(res.status).toBe(400);
  });

  test("submits a 50-question worksheet in one batch", async () => {
    const owner = await signUp();
    const learner = await signUp();
    const { worksheet, questions } = await createBulkWorksheet(owner.token, 50);
    const submission = await startSubmission(learner.token, worksheet.id);

    const entries = questions.map((question) => ({
      questionId: question.id,
      answers: [
        { slotId: slotId(question, 1), answerText: `Answer ${question.position}` },
      ],
    }));

    const res = await submitWorksheet(learner.token, worksheet.id, submission.id, entries);

    expect(res.status).toBe(200);
    const view = await res.json<ResultView>();
    expect(view.status).toBe("graded");
    expect(view.submittedAt).toBeTruthy();
    // Every question holds one point.
    expect(view.totalScore).toBe(50);
    expect(view.questions).toHaveLength(50);
  });
});
