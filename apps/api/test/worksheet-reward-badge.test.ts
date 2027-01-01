import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

/**
 * Tests for the shared worksheet reward badge of issue #215.
 * The closing answer writes one earn and returns it as `award`.
 */

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

// Small 1x1 PNG file for multipart badge create requests.
const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function pngFile() {
  const bytes = Uint8Array.from(atob(PNG_BASE64), (char) => char.charCodeAt(0));
  return new File([bytes], "badge.png", { type: "image/png" });
}

type Badge = {
  id: string;
  title: string;
  url: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
};

type BadgeSetting = {
  completionBadgeId: string;
  silverBadgeId: string;
  goldBadgeId: string;
};

type Award = {
  id: string;
  badgeId: string;
  title: string;
  url: string;
  earnedAt: string;
};

type EarnedBadge = {
  id: string;
  badgeId: string;
  title: string;
  url: string;
  earnedAt: string;
};

type AnswerResponse = {
  question: { id: string };
  progress: {
    correctCount: number;
    answeredCount: number;
    questionCount: number;
  };
  earnedBadges: EarnedBadge[];
  award: Award | null;
};

type SubmissionHeader = {
  id: string;
  worksheetId: string;
  userId: string;
  status: string;
  submittedAt: string | null;
  gradedAt: string | null;
};

type HeaderRow = {
  id: string;
  status: string;
  submittedAt: number | null;
  gradedAt: number | null;
};

type EarnRow = {
  id: string;
  userId: string;
  badgeId: string;
  worksheetSubmissionId: string | null;
  earnedAt: number;
};

type SeedQuestion = {
  id: string;
  position: number;
  slotId: string;
  expectedAnswer: string | null;
};

type OpenApiSchema = {
  $ref?: string;
  type?: string | string[];
  properties?: Record<string, OpenApiSchema>;
  items?: OpenApiSchema;
  anyOf?: OpenApiSchema[];
  oneOf?: OpenApiSchema[];
  allOf?: OpenApiSchema[];
};

type OpenApiOperation = {
  responses?: Record<
    string,
    { content?: Record<string, { schema?: OpenApiSchema }> }
  >;
};

type OpenApiDocument = {
  paths: Record<string, Record<string, OpenApiOperation>>;
  components: { schemas: Record<string, OpenApiSchema> };
};

// Convert unix seconds to an ISO date string.
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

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

// Sign up a user. Return the bearer token and the user id.
async function signUp(role = "admin") {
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
    .bind(role, body.user.id)
    .run();
  return { token: body.token, userId: body.user.id };
}

// Create one badge for the given user.
async function createBadge(token: string, title: string) {
  const form = new FormData();
  form.set("title", title);
  form.set("image", pngFile());
  const res = await app.request(
    new Request(`${BASE_URL}/api/v1/badges`, {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        Authorization: `Bearer ${token}`,
      },
      body: form,
    }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/badges must create the badge").toBe(201);
  return res.json<Badge>();
}

// Create the shared global setting for the given admin.
async function createSharedSetting(token: string) {
  const completion = await createBadge(token, "Completion");
  const silver = await createBadge(token, "Silver");
  const gold = await createBadge(token, "Gold");
  const setting: BadgeSetting = {
    completionBadgeId: completion.id,
    silverBadgeId: silver.id,
    goldBadgeId: gold.id,
  };
  const res = await app.request(
    authRequest("/api/v1/badge-settings", "PUT", token, setting),
    undefined,
    env,
  );
  expect(res.status, "PUT /api/v1/badge-settings must save").toBe(200);
  return { completion, silver, gold, setting };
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

// Insert short text questions and slots directly into the database.
async function seedTextQuestions(worksheetId: string, count: number) {
  const questions: SeedQuestion[] = [];
  const statements = [];
  for (let position = 1; position <= count; position++) {
    const id = crypto.randomUUID();
    const slotId = crypto.randomUUID();
    questions.push({
      id,
      position,
      slotId,
      expectedAnswer: `Answer ${position}`,
    });
    statements.push(
      env.DB.prepare(
        "INSERT INTO question " +
          "(id, worksheet_id, position, question_type, prompt_text) " +
          "VALUES (?, ?, ?, 'short_text', ?)",
      ).bind(id, worksheetId, position, `Prompt ${position}`),
    );
    statements.push(
      env.DB.prepare(
        "INSERT INTO question_answer_slot " +
          "(id, question_id, slot_index, slot_label, expected_answer) " +
          "VALUES (?, ?, 1, 'Answer', ?)",
      ).bind(slotId, id, `Answer ${position}`),
    );
  }
  for (let index = 0; index < statements.length; index += 50) {
    await env.DB.batch(statements.slice(index, index + 50));
  }
  return questions;
}

// Start one submission for the given learner.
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
  return res.json<SubmissionHeader>();
}

// Send one answer request.
function answerQuestion(
  token: string,
  worksheetId: string,
  questionId: string,
  body: unknown,
) {
  return app.request(
    authRequest(
      `/api/v1/worksheets/${worksheetId}/questions/${questionId}/answer`,
      "POST",
      token,
      body,
    ),
    undefined,
    env,
  );
}

// Insert graded question submissions directly into the database.
async function seedGradedQuestionSubmissions(
  submissionId: string,
  questions: SeedQuestion[],
  correctCount: number,
) {
  const statements = questions.map((question, index) =>
    env.DB.prepare(
      "INSERT INTO question_submission " +
        "(id, worksheet_submission_id, question_id, is_correct) " +
        "VALUES (?, ?, ?, ?)",
    ).bind(
      crypto.randomUUID(),
      submissionId,
      question.id,
      index < correctCount ? 1 : 0,
    ),
  );
  for (let index = 0; index < statements.length; index += 50) {
    await env.DB.batch(statements.slice(index, index + 50));
  }
}

// Complete a worksheet with the given correct and wrong counts.
async function completeRatedWorksheet(
  ownerToken: string,
  learnerToken: string,
  correct: number,
  wrong: number,
) {
  const total = correct + wrong;
  const worksheet = await createWorksheet(
    ownerToken,
    `Rated ${correct} of ${total}`,
  );
  const questions = await seedTextQuestions(worksheet.id, total);
  const submission = await startSubmission(learnerToken, worksheet.id);
  const last = questions[questions.length - 1]!;
  const previous = questions.slice(0, -1);
  await seedGradedQuestionSubmissions(
    submission.id,
    previous,
    correct - 1,
  );
  const res = await answerQuestion(
    learnerToken,
    worksheet.id,
    last.id,
    {
      answers: [{ slotId: last.slotId, answerText: last.expectedAnswer }],
    },
  );
  expect(res.status, "closing answer must return 201").toBe(201);
  const body = await res.json<AnswerResponse>();
  return { worksheet, submission, questions, last, body };
}

// Read one submission header row by id.
function findHeaderById(submissionId: string) {
  return env.DB.prepare(
    "SELECT id, status, submitted_at as submittedAt, " +
      "graded_at as gradedAt FROM worksheet_submission WHERE id = ?",
  )
    .bind(submissionId)
    .first<HeaderRow>();
}

// List the badge earning rows of one submission.
async function listEarnRowsForSubmission(submissionId: string) {
  const result = await env.DB.prepare(
    "SELECT id, user_id as userId, badge_id as badgeId, " +
      "worksheet_submission_id as worksheetSubmissionId, " +
      "earned_at as earnedAt FROM badge_earning " +
      "WHERE worksheet_submission_id = ?",
  )
    .bind(submissionId)
    .all<EarnRow>();
  return result.results;
}

// Insert one badge earning row directly.
async function insertEarnRow(input: {
  userId: string;
  badgeId: string;
  worksheetSubmissionId: string | null;
  earnedAt?: number;
}) {
  const id = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO badge_earning " +
      "(id, user_id, badge_id, worksheet_submission_id, earned_at) " +
      "VALUES (?, ?, ?, ?, ?)",
  )
    .bind(
      id,
      input.userId,
      input.badgeId,
      input.worksheetSubmissionId,
      input.earnedAt ?? 1_700_000_000,
    )
    .run();
  return id;
}

// Try to insert one badge earning row. Return true when the database rejects it.
async function insertEarnRowExpectFailure(input: {
  userId: string;
  badgeId: string;
  worksheetSubmissionId: string;
}) {
  try {
    await insertEarnRow(input);
    return false;
  } catch {
    return true;
  }
}

// Insert one worksheet override setting row directly.
async function insertOverrideSetting(
  worksheetId: string,
  setting: BadgeSetting,
  userId: string,
) {
  await env.DB.prepare(
    "INSERT INTO badge_setting " +
      "(id, worksheet_id, completion_badge_id, silver_badge_id, " +
      "gold_badge_id, created_by, updated_by) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(
      crypto.randomUUID(),
      worksheetId,
      setting.completionBadgeId,
      setting.silverBadgeId,
      setting.goldBadgeId,
      userId,
      userId,
    )
    .run();
}

// Resolve a local OpenAPI component reference.
function resolveSchema(
  doc: OpenApiDocument,
  schema?: OpenApiSchema,
): OpenApiSchema | undefined {
  if (!schema) {
    return undefined;
  }
  if (!schema.$ref) {
    return schema;
  }
  const name = schema.$ref.split("/").pop() ?? "";
  return doc.components.schemas[name];
}

// Find one property schema in a resolved OpenAPI schema.
function schemaForProperty(
  doc: OpenApiDocument,
  schema: OpenApiSchema | undefined,
  property: string,
): OpenApiSchema | undefined {
  const resolved = resolveSchema(doc, schema);
  if (!resolved) {
    return undefined;
  }
  if (resolved.properties?.[property]) {
    return resolved.properties[property];
  }
  for (const branch of [
    ...(resolved.anyOf ?? []),
    ...(resolved.oneOf ?? []),
    ...(resolved.allOf ?? []),
  ]) {
    const found = schemaForProperty(doc, branch, property);
    if (found) {
      return found;
    }
  }
  return undefined;
}

// Collect all property names of an OpenAPI schema.
function collectProperties(
  doc: OpenApiDocument,
  schema: OpenApiSchema | undefined,
  names = new Set<string>(),
): Set<string> {
  const resolved = resolveSchema(doc, schema);
  if (!resolved) {
    return names;
  }
  for (const [key, value] of Object.entries(resolved.properties ?? {})) {
    names.add(key);
    collectProperties(doc, value, names);
  }
  if (resolved.items) {
    collectProperties(doc, resolved.items, names);
  }
  for (const branch of [
    ...(resolved.anyOf ?? []),
    ...(resolved.oneOf ?? []),
    ...(resolved.allOf ?? []),
  ]) {
    collectProperties(doc, branch, names);
  }
  return names;
}

describe("worksheet reward badge tiers", () => {
  test("awards Gold for a 4 of 5 result with one wrong answer", async () => {
    const owner = await signUp();
    const learner = await signUp("user");
    const badges = await createSharedSetting(owner.token);

    const result = await completeRatedWorksheet(
      owner.token,
      learner.token,
      4,
      1,
    );

    expect(result.body.award?.badgeId).toBe(badges.gold.id);
  });

  test("awards Completion for a 3 of 5 result with two wrong answers", async () => {
    const owner = await signUp();
    const learner = await signUp("user");
    const badges = await createSharedSetting(owner.token);

    const result = await completeRatedWorksheet(
      owner.token,
      learner.token,
      3,
      2,
    );

    expect(result.body.award?.badgeId).toBe(badges.completion.id);
  });

  test("awards Gold for a 9 of 10 result", async () => {
    const owner = await signUp();
    const learner = await signUp("user");
    const badges = await createSharedSetting(owner.token);

    const result = await completeRatedWorksheet(
      owner.token,
      learner.token,
      9,
      1,
    );

    expect(result.body.award?.badgeId).toBe(badges.gold.id);
  });

  test("awards Silver for an 8 of 10 result", async () => {
    const owner = await signUp();
    const learner = await signUp("user");
    const badges = await createSharedSetting(owner.token);

    const result = await completeRatedWorksheet(
      owner.token,
      learner.token,
      8,
      2,
    );

    expect(result.body.award?.badgeId).toBe(badges.silver.id);
  });

  test("rounds 179 of 200 to 90 percent and awards Gold", async () => {
    const owner = await signUp();
    const learner = await signUp("user");
    const badges = await createSharedSetting(owner.token);

    const result = await completeRatedWorksheet(
      owner.token,
      learner.token,
      179,
      21,
    );

    expect(result.body.award?.badgeId).toBe(badges.gold.id);
  });

  test("rounds 17 of 19 to 89 percent and awards Silver", async () => {
    const owner = await signUp();
    const learner = await signUp("user");
    const badges = await createSharedSetting(owner.token);

    const result = await completeRatedWorksheet(
      owner.token,
      learner.token,
      17,
      2,
    );

    expect(result.body.award?.badgeId).toBe(badges.silver.id);
  });

  test("awards Completion for a 7 of 10 result below 80 percent", async () => {
    const owner = await signUp();
    const learner = await signUp("user");
    const badges = await createSharedSetting(owner.token);

    const result = await completeRatedWorksheet(
      owner.token,
      learner.token,
      7,
      3,
    );

    expect(result.body.award?.badgeId).toBe(badges.completion.id);
  });

  test("uses only the percent rule with fewer than 5 questions", async () => {
    const owner = await signUp();
    const learner = await signUp("user");
    const badges = await createSharedSetting(owner.token);

    const result = await completeRatedWorksheet(
      owner.token,
      learner.token,
      3,
      1,
    );

    expect(result.body.award?.badgeId).toBe(badges.completion.id);
  });
});

describe("worksheet reward badge award", () => {
  test("awards the shared global badge for a worksheet from another admin", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const learner = await signUp("user");
    const badges = await createSharedSetting(alice.token);

    const result = await completeRatedWorksheet(
      bob.token,
      learner.token,
      8,
      2,
    );

    expect(result.body.award).not.toBeNull();
    expect(result.body.award?.badgeId).toBe(badges.silver.id);
    expect(result.body.award?.title).toBe(badges.silver.title);
    expect(result.body.award?.url).toBe(badges.silver.url);
  });

  test("completes without an award when no global setting exists", async () => {
    const owner = await signUp();
    const learner = await signUp("user");
    const completion = await createBadge(owner.token, "Completion");
    const silver = await createBadge(owner.token, "Silver");
    const gold = await createBadge(owner.token, "Gold");
    const worksheet = await createWorksheet(owner.token, "No global setting");
    await insertOverrideSetting(
      worksheet.id,
      {
        completionBadgeId: completion.id,
        silverBadgeId: silver.id,
        goldBadgeId: gold.id,
      },
      owner.userId,
    );
    const questions = await seedTextQuestions(worksheet.id, 1);
    const question = questions[0]!;
    const submission = await startSubmission(learner.token, worksheet.id);

    const res = await answerQuestion(
      learner.token,
      worksheet.id,
      question.id,
      {
        answers: [
          { slotId: question.slotId, answerText: question.expectedAnswer },
        ],
      },
    );

    expect(res.status).toBe(201);
    const body = await res.json<AnswerResponse>();
    expect(body.award).toBeNull();
    const header = await findHeaderById(submission.id);
    expect(header?.status).toBe("graded");
    expect(await listEarnRowsForSubmission(submission.id)).toHaveLength(0);
  });

  test("leaves the submission submitted with no award when a question grade is null", async () => {
    const owner = await signUp();
    const learner = await signUp("user");
    await createSharedSetting(owner.token);
    const worksheet = await createWorksheet(owner.token, "Manual grade");
    const gradable = await seedTextQuestions(worksheet.id, 1);
    const manualId = crypto.randomUUID();
    const manualSlotId = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO question " +
        "(id, worksheet_id, position, question_type, prompt_text) " +
        "VALUES (?, ?, 2, 'short_text', 'Manual question')",
    )
      .bind(manualId, worksheet.id)
      .run();
    await env.DB.prepare(
      "INSERT INTO question_answer_slot " +
        "(id, question_id, slot_index, slot_label, expected_answer) " +
        "VALUES (?, ?, 1, 'Answer', null)",
    )
      .bind(manualSlotId, manualId)
      .run();
    const submission = await startSubmission(learner.token, worksheet.id);

    const firstRes = await answerQuestion(
      learner.token,
      worksheet.id,
      gradable[0]!.id,
      {
        answers: [
          {
            slotId: gradable[0]!.slotId,
            answerText: gradable[0]!.expectedAnswer,
          },
        ],
      },
    );
    expect(firstRes.status).toBe(201);
    const firstBody = await firstRes.json<AnswerResponse>();
    expect(firstBody.award).toBeNull();

    const secondRes = await answerQuestion(
      learner.token,
      worksheet.id,
      manualId,
      {
        answers: [{ slotId: manualSlotId, answerText: "Any answer" }],
      },
    );
    expect(secondRes.status).toBe(201);
    const secondBody = await secondRes.json<AnswerResponse>();
    expect(secondBody.award).toBeNull();
    const header = await findHeaderById(submission.id);
    expect(header?.status).toBe("submitted");
    expect(header?.gradedAt).toBeNull();
    expect(await listEarnRowsForSubmission(submission.id)).toHaveLength(0);
  });

  test("returns award null on an earlier answer", async () => {
    const owner = await signUp();
    const learner = await signUp("user");
    await createSharedSetting(owner.token);
    const worksheet = await createWorksheet(owner.token, "Earlier answer");
    const questions = await seedTextQuestions(worksheet.id, 2);
    const first = questions[0]!;
    const submission = await startSubmission(learner.token, worksheet.id);

    const res = await answerQuestion(learner.token, worksheet.id, first.id, {
      answers: [{ slotId: first.slotId, answerText: first.expectedAnswer }],
    });

    expect(res.status).toBe(201);
    const body = await res.json<AnswerResponse>();
    expect(body.award).toBeNull();
    const header = await findHeaderById(submission.id);
    expect(header?.status).toBe("in_progress");
    expect(await listEarnRowsForSubmission(submission.id)).toHaveLength(0);
  });

  test("writes one earn with the learner, badge, submission, and completion time", async () => {
    const owner = await signUp();
    const learner = await signUp("user");
    const badges = await createSharedSetting(owner.token);
    const result = await completeRatedWorksheet(
      owner.token,
      learner.token,
      4,
      1,
    );

    const award = result.body.award;
    expect(award).not.toBeNull();
    if (!award) {
      throw new Error("The closing answer has no award");
    }
    const header = await findHeaderById(result.submission.id);
    expect(header).not.toBeNull();
    const gradedAt = header?.gradedAt ?? null;
    expect(gradedAt).not.toBeNull();
    if (gradedAt === null) {
      throw new Error("The completed submission has no completion time");
    }
    expect(award.id).toBeTruthy();
    expect(award.badgeId).toBe(badges.gold.id);
    expect(award.title).toBe(badges.gold.title);
    expect(award.url).toBe(badges.gold.url);
    expect(award.earnedAt).toBe(iso(gradedAt));

    const earns = await listEarnRowsForSubmission(result.submission.id);
    expect(earns).toEqual([
      {
        id: award.id,
        userId: learner.userId,
        badgeId: badges.gold.id,
        worksheetSubmissionId: result.submission.id,
        earnedAt: gradedAt,
      },
    ]);
    expect(result.body.earnedBadges).toContainEqual(award);

    const progressRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${result.worksheet.id}/progress`,
        "GET",
        learner.token,
      ),
      undefined,
      env,
    );
    expect(progressRes.status).toBe(200);
    const progressBody = await progressRes.json<{
      earnedBadges: EarnedBadge[];
    }>();
    expect(progressBody.earnedBadges).toContainEqual(award);
  });

  test("returns 409 on a repeat answer and keeps one earn", async () => {
    const owner = await signUp();
    const learner = await signUp("user");
    await createSharedSetting(owner.token);
    const result = await completeRatedWorksheet(
      owner.token,
      learner.token,
      4,
      1,
    );
    expect(result.body.award).not.toBeNull();
    const award = result.body.award;
    if (!award) {
      throw new Error("The closing answer has no award");
    }

    const repeatRes = await answerQuestion(
      learner.token,
      result.worksheet.id,
      result.last.id,
      {
        answers: [
          {
            slotId: result.last.slotId,
            answerText: result.last.expectedAnswer,
          },
        ],
      },
    );

    expect(repeatRes.status).toBe(409);
    expect(repeatRes.headers.get("content-type")).toContain("application/json");
    expect(await repeatRes.json<Record<string, unknown>>()).not.toHaveProperty(
      "award",
    );
    const earns = await listEarnRowsForSubmission(result.submission.id);
    expect(earns).toHaveLength(1);
    expect(earns[0]?.id).toBe(award.id);
  });

  test("rejects a second earn for the same submission and allows null submission ids", async () => {
    const owner = await signUp();
    const learner = await signUp("user");
    const badge = await createBadge(owner.token, "Gold");
    const worksheet = await createWorksheet(owner.token, "Unique earn");
    const submission = await startSubmission(learner.token, worksheet.id);
    const firstId = await insertEarnRow({
      userId: learner.userId,
      badgeId: badge.id,
      worksheetSubmissionId: submission.id,
    });

    const rejected = await insertEarnRowExpectFailure({
      userId: learner.userId,
      badgeId: badge.id,
      worksheetSubmissionId: submission.id,
    });
    expect(rejected, "a second earn of the submission must fail").toBe(true);

    const nullOne = await insertEarnRow({
      userId: learner.userId,
      badgeId: badge.id,
      worksheetSubmissionId: null,
    });
    const nullTwo = await insertEarnRow({
      userId: learner.userId,
      badgeId: badge.id,
      worksheetSubmissionId: null,
    });
    expect(new Set([firstId, nullOne, nullTwo]).size).toBe(3);
  });

  test("rolls back the closing answer when the award write fails", async () => {
    const owner = await signUp();
    const learner = await signUp("user");
    await createSharedSetting(owner.token);
    const worksheet = await createWorksheet(owner.token, "Failed award");
    const questions = await seedTextQuestions(worksheet.id, 1);
    const question = questions[0]!;
    const submission = await startSubmission(learner.token, worksheet.id);

    await env.DB.prepare(
      "CREATE TRIGGER fail_badge_earning BEFORE INSERT ON badge_earning " +
        "BEGIN SELECT RAISE(ABORT, 'forced award failure'); END",
    ).run();
    try {
      const res = await answerQuestion(
        learner.token,
        worksheet.id,
        question.id,
        {
          answers: [
            { slotId: question.slotId, answerText: question.expectedAnswer },
          ],
        },
      );
      const header = await findHeaderById(submission.id);
      const earns = await listEarnRowsForSubmission(submission.id);

      expect(res.status).toBe(500);
      expect(header?.status).not.toBe("graded");
      expect(earns).toHaveLength(0);
    } finally {
      await env.DB.prepare("DROP TRIGGER IF EXISTS fail_badge_earning").run();
    }
  });

  test("does not award an old completed submission after the setting is created", async () => {
    const owner = await signUp();
    const learner = await signUp("user");
    const worksheet = await createWorksheet(owner.token, "Old completion");
    const questions = await seedTextQuestions(worksheet.id, 1);
    const question = questions[0]!;
    const submission = await startSubmission(learner.token, worksheet.id);

    const firstRes = await answerQuestion(
      learner.token,
      worksheet.id,
      question.id,
      {
        answers: [
          { slotId: question.slotId, answerText: question.expectedAnswer },
        ],
      },
    );
    expect(firstRes.status).toBe(201);
    const firstBody = await firstRes.json<AnswerResponse>();
    expect(firstBody.award).toBeNull();

    await createSharedSetting(owner.token);

    const repeatRes = await answerQuestion(
      learner.token,
      worksheet.id,
      question.id,
      {
        answers: [
          { slotId: question.slotId, answerText: question.expectedAnswer },
        ],
      },
    );
    expect(repeatRes.status).toBe(409);
    expect(await listEarnRowsForSubmission(submission.id)).toHaveLength(0);
  });

  test("documents the award in the OpenAPI answer response schema", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);
    const doc = await res.json<OpenApiDocument>();
    const operation =
      doc.paths[
        "/api/v1/worksheets/{worksheetId}/questions/{questionId}/answer"
      ]?.post;
    expect(operation).toBeDefined();
    const responseSchema =
      operation?.responses?.["201"]?.content?.["application/json"]?.schema;
    const answerSchema = resolveSchema(doc, responseSchema);
    expect(answerSchema?.properties).toHaveProperty("award");

    const awardSchema = schemaForProperty(doc, responseSchema, "award");
    const names = collectProperties(doc, awardSchema);
    for (const key of ["id", "badgeId", "title", "url", "earnedAt"]) {
      expect(names.has(key), `award schema must include ${key}`).toBe(true);
    }
  });
});
