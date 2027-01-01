import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin and base URL from vitest.config.ts.
const ORIGIN = "http://localhost:3000";
const BASE_URL = "http://localhost:8787";

type QuestionOption = {
  id: string;
  label: string;
  position: number;
  isCorrect?: boolean;
};

type Question = {
  id: string;
  worksheetId: string;
  questionType: string;
  options: QuestionOption[];
};

type OptionInput = {
  label: string;
  position: number;
  isCorrect: boolean;
};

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

async function createWorksheet(token: string, title: string) {
  const res = await app.request(
    authRequest("/api/v1/worksheets", "POST", token, { title }),
    undefined,
    env,
  );
  expect(res.status).toBe(201);
  return res.json<{ id: string }>();
}

async function createChoiceQuestion(
  token: string,
  worksheetId: string,
  questionType: "single_choice" | "multiple_choice",
  options: OptionInput[] = [
    { label: "Option A", position: 1, isCorrect: true },
    { label: "Option B", position: 2, isCorrect: false },
  ],
) {
  const res = await app.request(
    authRequest(
      `/api/v1/worksheets/${worksheetId}/questions`,
      "POST",
      token,
      {
        position: 1,
        questionType,
        promptText: "Pick an option",
        options,
      },
    ),
    undefined,
    env,
  );
  expect(res.status).toBe(201);
  return res.json<Question>();
}

async function createTextQuestion(token: string, worksheetId: string) {
  const res = await app.request(
    authRequest(
      `/api/v1/worksheets/${worksheetId}/questions`,
      "POST",
      token,
      {
        position: 1,
        questionType: "short_text",
        promptText: "Type an answer",
        answerSlots: [{ slotIndex: 1 }],
      },
    ),
    undefined,
    env,
  );
  expect(res.status).toBe(201);
  return res.json<Question>();
}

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
  expect(res.status).toBe(200);
  return res.json<Question>();
}

function addOption(
  token: string,
  worksheetId: string,
  questionId: string,
  body: unknown,
) {
  return app.request(
    authRequest(
      `/api/v1/worksheets/${worksheetId}/questions/${questionId}/options`,
      "POST",
      token,
      body,
    ),
    undefined,
    env,
  );
}

function deleteOption(
  token: string,
  worksheetId: string,
  questionId: string,
  optionId: string,
) {
  return app.request(
    authRequest(
      `/api/v1/worksheets/${worksheetId}/questions/${questionId}/options/${optionId}`,
      "DELETE",
      token,
    ),
    undefined,
    env,
  );
}

describe("question option endpoints", () => {
  test("adds an option at the next position", async () => {
    const user = await signUp();

    for (const questionType of [
      "single_choice",
      "multiple_choice",
    ] as const) {
      const worksheet = await createWorksheet(
        user.token,
        `${questionType} worksheet`,
      );
      const question = await createChoiceQuestion(
        user.token,
        worksheet.id,
        questionType,
      );

      const res = await addOption(user.token, worksheet.id, question.id, {
        label: "Option C",
        isCorrect: false,
      });

      expect(res.status, questionType).toBe(201);
      const added = await res.json<QuestionOption>();
      expect(added.id).toBeTruthy();
      expect(added).toMatchObject({
        label: "Option C",
        position: 3,
        isCorrect: false,
      });

      const view = await getQuestion(user.token, worksheet.id, question.id);
      expect(view.options.map((option) => option.id)).toEqual([
        ...question.options.map((option) => option.id),
        added.id,
      ]);
      expect(view.options.map((option) => option.position)).toEqual([1, 2, 3]);
    }
  });

  test("soft-deletes an option and keeps past submissions", async () => {
    const owner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Delete worksheet");
    const question = await createChoiceQuestion(
      owner.token,
      worksheet.id,
      "multiple_choice",
      [
        { label: "Option A", position: 1, isCorrect: true },
        { label: "Option B", position: 2, isCorrect: false },
        { label: "Option C", position: 3, isCorrect: true },
      ],
    );
    const removed = question.options[2];

    const submissionId = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO worksheet_submission (id, worksheet_id, user_id, status) " +
        "VALUES (?, ?, ?, 'in_progress')",
    )
      .bind(submissionId, worksheet.id, owner.userId)
      .run();
    const questionSubmissionId = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO question_submission (id, worksheet_submission_id, question_id) " +
        "VALUES (?, ?, ?)",
    )
      .bind(questionSubmissionId, submissionId, question.id)
      .run();
    await env.DB.prepare(
      "INSERT INTO question_submission_option " +
        "(id, question_submission_id, question_option_id) VALUES (?, ?, ?)",
    )
      .bind(crypto.randomUUID(), questionSubmissionId, removed.id)
      .run();

    const res = await deleteOption(
      owner.token,
      worksheet.id,
      question.id,
      removed.id,
    );

    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");

    const view = await getQuestion(owner.token, worksheet.id, question.id);
    expect(view.options).toHaveLength(2);
    expect(view.options.map((option) => option.id)).toEqual(
      question.options.slice(0, 2).map((option) => option.id),
    );

    const optionRow = await env.DB.prepare(
      "SELECT deleted_at FROM question_option WHERE id = ?",
    )
      .bind(removed.id)
      .first<{ deleted_at: number | null }>();
    expect(optionRow?.deleted_at).not.toBeNull();

    const selectedRow = await env.DB.prepare(
      "SELECT id FROM question_submission_option WHERE question_option_id = ?",
    )
      .bind(removed.id)
      .first();
    expect(selectedRow).not.toBeNull();
  });

  test("excludes a deleted option from the PATCH option check", async () => {
    const owner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Patch worksheet");
    const question = await createChoiceQuestion(
      owner.token,
      worksheet.id,
      "single_choice",
      [
        { label: "Option A", position: 1, isCorrect: true },
        { label: "Option B", position: 2, isCorrect: false },
        { label: "Option C", position: 3, isCorrect: false },
      ],
    );
    const removed = question.options[2];
    const remaining = question.options.slice(0, 2);

    const deleteRes = await deleteOption(
      owner.token,
      worksheet.id,
      question.id,
      removed.id,
    );
    expect(deleteRes.status).toBe(204);

    const patchRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        owner.token,
        {
          options: remaining.map((option) => ({
            id: option.id,
            label: option.label,
            isCorrect: option.isCorrect,
          })),
        },
      ),
      undefined,
      env,
    );
    expect(patchRes.status).toBe(200);
    const body = await patchRes.json<Question>();
    expect(body.options.map((option) => option.id)).toEqual(
      remaining.map((option) => option.id),
    );

    const staleRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        owner.token,
        {
          options: [
            ...remaining.map((option) => ({
              id: option.id,
              label: option.label,
              isCorrect: option.isCorrect,
            })),
            {
              id: removed.id,
              label: removed.label,
              isCorrect: removed.isCorrect,
            },
          ],
        },
      ),
      undefined,
      env,
    );
    expect(staleRes.status).toBe(400);
  });

  test("rejects adding an option when 20 options exist", async () => {
    const owner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Max worksheet");
    const options = Array.from({ length: 20 }, (_, index) => ({
      label: `Option ${index + 1}`,
      position: index + 1,
      isCorrect: index === 0,
    }));
    const question = await createChoiceQuestion(
      owner.token,
      worksheet.id,
      "multiple_choice",
      options,
    );

    const res = await addOption(owner.token, worksheet.id, question.id, {
      label: "Option 21",
      isCorrect: false,
    });

    expect(res.status).toBe(400);
    const view = await getQuestion(owner.token, worksheet.id, question.id);
    expect(view.options).toHaveLength(20);
  });

  test("rejects removing an option when only two remain on a single choice question", async () => {
    const owner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Min worksheet");
    const question = await createChoiceQuestion(
      owner.token,
      worksheet.id,
      "single_choice",
    );

    const res = await deleteOption(
      owner.token,
      worksheet.id,
      question.id,
      question.options[1].id,
    );

    expect(res.status).toBe(400);
    const view = await getQuestion(owner.token, worksheet.id, question.id);
    expect(view.options).toHaveLength(2);
  });

  test("rejects deleting the only correct option of a choice question", async () => {
    const owner = await signUp();

    for (const questionType of [
      "single_choice",
      "multiple_choice",
    ] as const) {
      const worksheet = await createWorksheet(
        owner.token,
        `${questionType} correct worksheet`,
      );
      const question = await createChoiceQuestion(
        owner.token,
        worksheet.id,
        questionType,
        [
          { label: "Option A", position: 1, isCorrect: true },
          { label: "Option B", position: 2, isCorrect: false },
          { label: "Option C", position: 3, isCorrect: false },
        ],
      );

      const res = await deleteOption(
        owner.token,
        worksheet.id,
        question.id,
        question.options[0].id,
      );

      expect(res.status, questionType).toBe(400);
      const view = await getQuestion(owner.token, worksheet.id, question.id);
      expect(view.options, questionType).toHaveLength(3);
      expect(view.options[0].isCorrect, questionType).toBe(true);
    }
  });

  test("rejects adding an option with an empty label", async () => {
    const owner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Empty label");
    const question = await createChoiceQuestion(
      owner.token,
      worksheet.id,
      "single_choice",
    );

    const res = await addOption(owner.token, worksheet.id, question.id, {
      label: "",
      isCorrect: false,
    });

    expect(res.status).toBe(400);
    const view = await getQuestion(owner.token, worksheet.id, question.id);
    expect(view.options).toHaveLength(2);
  });

  test("rejects option mutations on a text question", async () => {
    const owner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Text worksheet");
    const question = await createTextQuestion(owner.token, worksheet.id);

    const postRes = await addOption(owner.token, worksheet.id, question.id, {
      label: "Not allowed",
      isCorrect: false,
    });
    expect(postRes.status).toBe(400);

    const deleteRes = await deleteOption(
      owner.token,
      worksheet.id,
      question.id,
      "some-option-id",
    );
    expect(deleteRes.status).toBe(400);
  });

  test("rejects option mutations on a published worksheet", async () => {
    const owner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Published worksheet");
    const question = await createChoiceQuestion(
      owner.token,
      worksheet.id,
      "single_choice",
    );

    const publishRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}`,
        "PATCH",
        owner.token,
        { isPublished: true },
      ),
      undefined,
      env,
    );
    expect(publishRes.status).toBe(200);

    const postRes = await addOption(owner.token, worksheet.id, question.id, {
      label: "Option C",
      isCorrect: false,
    });
    expect(postRes.status).toBe(400);
    expect((await postRes.json<{ error: string }>()).error).toMatch(/published/i);

    const deleteRes = await deleteOption(
      owner.token,
      worksheet.id,
      question.id,
      question.options[1].id,
    );
    expect(deleteRes.status).toBe(400);
    expect((await deleteRes.json<{ error: string }>()).error).toMatch(
      /published/i,
    );
  });

  test("rejects a second correct option on a single choice question", async () => {
    const owner = await signUp();
    const worksheet = await createWorksheet(
      owner.token,
      "Single correct worksheet",
    );
    const question = await createChoiceQuestion(
      owner.token,
      worksheet.id,
      "single_choice",
    );

    const res = await addOption(owner.token, worksheet.id, question.id, {
      label: "Option C",
      isCorrect: true,
    });

    expect(res.status).toBe(400);
    expect((await res.json<{ error: string }>()).error).toMatch(
      /exactly one correct option/i,
    );
    const view = await getQuestion(owner.token, worksheet.id, question.id);
    expect(view.options).toHaveLength(2);
    expect(view.options.filter((option) => option.isCorrect)).toHaveLength(1);
  });

  test("adds and removes options in one atomic PATCH", async () => {
    const owner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Atomic PATCH");
    const question = await createChoiceQuestion(
      owner.token,
      worksheet.id,
      "single_choice",
    );
    const [first, second] = question.options;

    // A duplicate position fails the whole PATCH, so the new option
    // must not exist after the failed request.
    const blockerRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions`,
        "POST",
        owner.token,
        {
          position: 2,
          questionType: "short_text",
          promptText: "Blocker",
          answerSlots: [{ slotIndex: 1 }],
        },
      ),
      undefined,
      env,
    );
    expect(blockerRes.status).toBe(201);

    const failedRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        owner.token,
        {
          position: 2,
          promptText: "Pick an option",
          options: [
            {
              id: first.id,
              label: first.label,
              isCorrect: true,
            },
          ],
          newOptions: [{ label: "Option C", isCorrect: false }],
          removedOptionIds: [second.id],
        },
      ),
      undefined,
      env,
    );
    expect(failedRes.status).toBe(400);
    expect((await failedRes.json<{ error: string }>()).error).toMatch(
      /position already in use/i,
    );

    let view = await getQuestion(owner.token, worksheet.id, question.id);
    expect(view.options.map((option) => option.id)).toEqual([
      first.id,
      second.id,
    ]);

    // The retry with a free position commits the add and remove together.
    const retryRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
        "PATCH",
        owner.token,
        {
          position: 3,
          promptText: "Pick an option",
          options: [
            {
              id: first.id,
              label: first.label,
              isCorrect: true,
            },
          ],
          newOptions: [{ label: "Option C", isCorrect: false }],
          removedOptionIds: [second.id],
        },
      ),
      undefined,
      env,
    );
    expect(retryRes.status).toBe(200);
    view = await getQuestion(owner.token, worksheet.id, question.id);
    expect(view.options).toMatchObject([
      { id: first.id, label: first.label, isCorrect: true },
      { label: "Option C", isCorrect: false },
    ]);
    const deletedRow = await env.DB.prepare(
      "SELECT deleted_at FROM question_option WHERE id = ?",
    )
      .bind(second.id)
      .first<{ deleted_at: number | null }>();
    expect(deletedRow?.deleted_at).not.toBeNull();
  });

  test("hides a deleted option from the learner progress view", async () => {
    const owner = await signUp();
    const worksheet = await createWorksheet(owner.token, "Progress delete");
    const question = await createChoiceQuestion(
      owner.token,
      worksheet.id,
      "multiple_choice",
      [
        { label: "Option A", position: 1, isCorrect: true },
        { label: "Option B", position: 2, isCorrect: false },
        { label: "Option C", position: 3, isCorrect: true },
      ],
    );
    const removed = question.options[2];

    const deleteRes = await deleteOption(
      owner.token,
      worksheet.id,
      question.id,
      removed.id,
    );
    expect(deleteRes.status).toBe(204);

    const progressRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/progress`,
        "GET",
        owner.token,
      ),
      undefined,
      env,
    );
    expect(progressRes.status).toBe(200);
    const progress = await progressRes.json<{
      questions: Array<{
        id: string;
        options: Array<{ id: string; label: string }>;
      }>;
    }>();
    const row = progress.questions.find((item) => item.id === question.id);
    expect(row?.options.map((option) => option.id)).toEqual(
      question.options.slice(0, 2).map((option) => option.id),
    );
  });

  test("keeps a deleted option in the progress view only when selected", async () => {
    const owner = await signUp();
    const worksheet = await createWorksheet(
      owner.token,
      "Progress selected delete",
    );
    const question = await createChoiceQuestion(
      owner.token,
      worksheet.id,
      "multiple_choice",
      [
        { label: "Option A", position: 1, isCorrect: true },
        { label: "Option B", position: 2, isCorrect: false },
        { label: "Option C", position: 3, isCorrect: true },
      ],
    );
    const removed = question.options[2];

    const startRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/submissions`,
        "POST",
        owner.token,
      ),
      undefined,
      env,
    );
    expect([200, 201]).toContain(startRes.status);

    const answerRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${question.id}/answer`,
        "POST",
        owner.token,
        { optionIds: [removed.id] },
      ),
      undefined,
      env,
    );
    expect(answerRes.status).toBe(201);

    const deleteRes = await deleteOption(
      owner.token,
      worksheet.id,
      question.id,
      removed.id,
    );
    expect(deleteRes.status).toBe(204);

    // The owner is the learner, so the selected deleted option stays
    // visible in the review view.
    const progressRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/progress`,
        "GET",
        owner.token,
      ),
      undefined,
      env,
    );
    expect(progressRes.status).toBe(200);
    const progress = await progressRes.json<{
      questions: Array<{
        id: string;
        options: Array<{ id: string; label: string }>;
        answer: { selectedOptionIds: string[] } | null;
      }>;
    }>();
    const row = progress.questions.find((item) => item.id === question.id);
    expect(row?.options.map((option) => option.id)).toEqual([
      question.options[0].id,
      question.options[1].id,
      removed.id,
    ]);
    expect(row?.answer?.selectedOptionIds).toEqual([removed.id]);
  });

  test("rejects option mutations from a user who does not own the worksheet", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const worksheet = await createWorksheet(alice.token, "Alice worksheet");
    const question = await createChoiceQuestion(
      alice.token,
      worksheet.id,
      "single_choice",
    );

    const postRes = await addOption(bob.token, worksheet.id, question.id, {
      label: "Bob option",
      isCorrect: false,
    });
    expect(postRes.status).toBe(404);
    expect(postRes.headers.get("content-type")).toContain("application/json");
    expect(await postRes.json()).toEqual({ error: "Worksheet not found" });

    const deleteRes = await deleteOption(
      bob.token,
      worksheet.id,
      question.id,
      question.options[1].id,
    );
    expect(deleteRes.status).toBe(404);
    expect(deleteRes.headers.get("content-type")).toContain("application/json");
    expect(await deleteRes.json()).toEqual({ error: "Worksheet not found" });
  });
});
