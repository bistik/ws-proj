import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

// Small 1x1 PNG file for multipart badge requests.
const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

type Role = "user" | "teacher" | "admin";

type TestUser = {
  token: string;
  userId: string;
};

type ContentIds = {
  trackId: string;
  unitId: string;
  worksheetId: string;
  questionId: string;
};

type AdminFixture = {
  badgeIds: string[];
};

function pngFile() {
  const bytes = Uint8Array.from(atob(PNG_BASE64), (char) => char.charCodeAt(0));
  return new File([bytes], "badge.png", { type: "image/png" });
}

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

// Build an authenticated multipart request with a bearer token.
function authMultipartRequest(
  path: string,
  method: string,
  token: string,
  form: FormData,
) {
  return new Request(`${BASE_URL}${path}`, {
    method,
    headers: {
      Origin: ORIGIN,
      Authorization: `Bearer ${token}`,
    },
    body: form,
  });
}

// Form body with a title and an optional image.
function badgeForm(title: string, image?: File) {
  const form = new FormData();
  form.set("title", title);
  if (image) {
    form.set("image", image);
  }
  return form;
}

// Sign up a user with the requested role. Return the token and user id.
async function signUp(role: Role = "user"): Promise<TestUser> {
  const email = `role-api-${crypto.randomUUID()}@example.com`;
  const res = await app.request(
    jsonRequest("/api/auth/sign-up/email", "POST", {
      name: `Role ${role}`,
      email,
      password: "password123",
    }),
    undefined,
    env,
  );
  expect(res.status, "sign-up must create the user").toBe(200);
  const body = await res.json<{ token: string; user: { id: string } }>();
  if (role !== "user") {
    await env.DB.prepare("UPDATE user SET role = ?, email_verified = 1 WHERE id = ?")
      .bind(role, body.user.id)
      .run();
  }
  return { token: body.token, userId: body.user.id };
}

// Insert owned content directly. The seed does not need authoring routes.
async function seedContent(userId: string): Promise<ContentIds> {
  const trackId = crypto.randomUUID();
  const unitId = crypto.randomUUID();
  const worksheetId = crypto.randomUUID();
  const questionId = crypto.randomUUID();

  await env.DB.prepare(
    "INSERT INTO track (id, title, user_id) VALUES (?, ?, ?)",
  )
    .bind(trackId, "Seeded track", userId)
    .run();
  await env.DB.prepare(
    "INSERT INTO unit (id, title, user_id, track_id) VALUES (?, ?, ?, ?)",
  )
    .bind(unitId, "Seeded unit", userId, trackId)
    .run();
  await env.DB.prepare(
    "INSERT INTO worksheet (id, title, user_id, unit_id) VALUES (?, ?, ?, ?)",
  )
    .bind(worksheetId, "Seeded worksheet", userId, unitId)
    .run();
  await env.DB.prepare(
    "INSERT INTO question " +
      "(id, worksheet_id, position, question_type, prompt_text) " +
      "VALUES (?, ?, 1, 'short_text', ?)",
  )
    .bind(questionId, worksheetId, "Seeded question")
    .run();

  return { trackId, unitId, worksheetId, questionId };
}

// Insert badges directly for admin-only route fixtures.
async function seedBadges(
  createdBy: string,
  count: number,
): Promise<AdminFixture> {
  const badgeIds: string[] = [];
  for (let index = 0; index < count; index++) {
    const id = crypto.randomUUID();
    badgeIds.push(id);
    await env.DB.prepare(
      "INSERT INTO badge (id, title, url, created_by) VALUES (?, ?, ?, ?)",
    )
      .bind(id, `Seeded badge ${index}`, "https://example.com/badge.png", createdBy)
      .run();
  }
  return { badgeIds };
}

// Create owned track, unit, worksheet, and question through the API.
async function authorOwnedContent(user: TestUser) {
  const trackRes = await app.request(
    authRequest("/api/v1/tracks", "POST", user.token, { title: "Own track" }),
    undefined,
    env,
  );
  expect(trackRes.status, "teacher must create an owned track").toBe(201);
  const track = await trackRes.json<{ id: string }>();

  const unitRes = await app.request(
    authRequest("/api/v1/units", "POST", user.token, { title: "Own unit" }),
    undefined,
    env,
  );
  expect(unitRes.status, "teacher must create an owned unit").toBe(201);
  const unit = await unitRes.json<{ id: string }>();

  const worksheetRes = await app.request(
    authRequest("/api/v1/worksheets", "POST", user.token, {
      title: "Own worksheet",
    }),
    undefined,
    env,
  );
  expect(worksheetRes.status, "teacher must create an owned worksheet").toBe(
    201,
  );
  const worksheet = await worksheetRes.json<{ id: string }>();

  const questionRes = await app.request(
    authRequest(
      `/api/v1/worksheets/${worksheet.id}/questions`,
      "POST",
      user.token,
      {
        position: 1,
        questionType: "short_text",
        promptText: "Own question",
        answerSlots: [
          { slotIndex: 1, slotLabel: "Answer", expectedAnswer: "Answer" },
        ],
      },
    ),
    undefined,
    env,
  );
  expect(questionRes.status, "teacher must create an owned question").toBe(
    201,
  );
  const question = await questionRes.json<{
    id: string;
    answerSlots: Array<{ id: string }>;
  }>();

  return {
    trackId: track.id,
    unitId: unit.id,
    worksheetId: worksheet.id,
    questionId: question.id,
    slotId: question.answerSlots[0].id,
  };
}

type AuthoringCase = {
  name: string;
  method: string;
  path: (ids: ContentIds) => string;
  body: unknown;
};

const createQuestionBody = {
  position: 2,
  questionType: "short_text",
  promptText: "New question",
  answerSlots: [
    { slotIndex: 1, slotLabel: "Answer", expectedAnswer: "Answer" },
  ],
};

const AUTHORING_CASES: AuthoringCase[] = [
  {
    name: "create a track",
    method: "POST",
    path: () => "/api/v1/tracks",
    body: { title: "New track" },
  },
  {
    name: "update a track",
    method: "PATCH",
    path: (ids) => `/api/v1/tracks/${ids.trackId}`,
    body: { title: "Updated track" },
  },
  {
    name: "create a unit",
    method: "POST",
    path: () => "/api/v1/units",
    body: { title: "New unit" },
  },
  {
    name: "update a unit",
    method: "PATCH",
    path: (ids) => `/api/v1/units/${ids.unitId}`,
    body: { title: "Updated unit" },
  },
  {
    name: "create a worksheet",
    method: "POST",
    path: () => "/api/v1/worksheets",
    body: { title: "New worksheet" },
  },
  {
    name: "update a worksheet",
    method: "PATCH",
    path: (ids) => `/api/v1/worksheets/${ids.worksheetId}`,
    body: { title: "Updated worksheet" },
  },
  {
    name: "create a question",
    method: "POST",
    path: (ids) => `/api/v1/worksheets/${ids.worksheetId}/questions`,
    body: createQuestionBody,
  },
  {
    name: "update a question",
    method: "PATCH",
    path: (ids) =>
      `/api/v1/worksheets/${ids.worksheetId}/questions/${ids.questionId}`,
    body: { promptText: "Updated question" },
  },
];

type AdminRouteCase = {
  name: string;
  adminStatus: number;
  request: (token: string, fixture: AdminFixture) => Request;
};

const ADMIN_ONLY_CASES: AdminRouteCase[] = [
  {
    name: "list users",
    adminStatus: 200,
    request: (token) => authRequest("/api/v1/users", "GET", token),
  },
  {
    name: "create a badge",
    adminStatus: 201,
    request: (token) =>
      authMultipartRequest(
        "/api/v1/badges",
        "POST",
        token,
        badgeForm("New badge", pngFile()),
      ),
  },
  {
    name: "update a badge",
    adminStatus: 200,
    request: (token, fixture) =>
      authMultipartRequest(
        `/api/v1/badges/${fixture.badgeIds[0]}`,
        "PATCH",
        token,
        badgeForm("Updated badge"),
      ),
  },
  {
    name: "delete a badge",
    adminStatus: 204,
    request: (token, fixture) =>
      authRequest(`/api/v1/badges/${fixture.badgeIds[0]}`, "DELETE", token),
  },
  {
    name: "replace badge settings",
    adminStatus: 200,
    request: (token, fixture) =>
      authRequest("/api/v1/badge-settings", "PUT", token, {
        completionBadgeId: fixture.badgeIds[0],
        silverBadgeId: fixture.badgeIds[1],
        goldBadgeId: fixture.badgeIds[2],
      }),
  },
];

const ROLES: Role[] = ["user", "teacher", "admin"];

describe("role and ownership enforcement", () => {
  test.each(AUTHORING_CASES)(
    "rejects a user authoring request to $name with 403",
    async ({ method, path, body }) => {
      const user = await signUp("user");
      const ids = await seedContent(user.userId);
      const res = await app.request(
        authRequest(path(ids), method, user.token, body),
        undefined,
        env,
      );

      expect(res.status).toBe(403);
    },
  );

  test.each(
    ROLES.flatMap((role) =>
      ADMIN_ONLY_CASES.map((route) => ({ role, ...route })),
    ),
  )(
    "enforces admin-only access for $role on $name",
    async ({ role, adminStatus, request }) => {
      const user = await signUp(role);
      const fixture = await seedBadges(user.userId, 3);
      const res = await app.request(request(user.token, fixture), undefined, env);

      expect(res.status).toBe(role === "admin" ? adminStatus : 403);
    },
  );

  test("allows a teacher to author owned content", async () => {
    const teacher = await signUp("teacher");
    await authorOwnedContent(teacher);
  });

  test("allows an admin to author owned content", async () => {
    const admin = await signUp("admin");
    await authorOwnedContent(admin);
  });

  test.each([
    {
      name: "update a track",
      method: "PATCH",
      path: (ids: ContentIds) => `/api/v1/tracks/${ids.trackId}`,
      body: { title: "Changed" },
    },
    {
      name: "update a unit",
      method: "PATCH",
      path: (ids: ContentIds) => `/api/v1/units/${ids.unitId}`,
      body: { title: "Changed" },
    },
    {
      name: "update a worksheet",
      method: "PATCH",
      path: (ids: ContentIds) => `/api/v1/worksheets/${ids.worksheetId}`,
      body: { title: "Changed" },
    },
    {
      name: "update a question",
      method: "PATCH",
      path: (ids: ContentIds) =>
        `/api/v1/worksheets/${ids.worksheetId}/questions/${ids.questionId}`,
      body: { promptText: "Changed" },
    },
  ])(
    "returns 404 when a teacher tries to $name owned by another user",
    async ({ method, path, body }) => {
      const owner = await signUp("teacher");
      const teacher = await signUp("teacher");
      const ids = await seedContent(owner.userId);

      const res = await app.request(
        authRequest(path(ids), method, teacher.token, body),
        undefined,
        env,
      );

      expect(res.status).toBe(404);
    },
  );

  test("keeps the learner submission flow working for a user", async () => {
    const owner = await signUp("teacher");
    const content = await authorOwnedContent(owner);
    const learner = await signUp("user");

    const startRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${content.worksheetId}/submissions`,
        "POST",
        learner.token,
      ),
      undefined,
      env,
    );
    expect(startRes.status).toBe(201);
    const startBody = await startRes.json<{ userId: string }>();
    expect(startBody.userId).toBe(learner.userId);

    const answerPath =
      `/api/v1/worksheets/${content.worksheetId}/questions/` +
      `${content.questionId}/answer`;
    const answerBody = {
      answers: [{ slotId: content.slotId, answerText: "Answer" }],
    };
    const firstAnswer = await app.request(
      authRequest(answerPath, "POST", learner.token, answerBody),
      undefined,
      env,
    );
    expect(firstAnswer.status).toBe(201);

    const repeatedAnswer = await app.request(
      authRequest(answerPath, "POST", learner.token, answerBody),
      undefined,
      env,
    );
    expect(repeatedAnswer.status).toBe(409);
  });

  test.each(["teacher"] as Role[])(
    "keeps submission writes scoped to the learner for a %s",
    async (role) => {
      const owner = await signUp("teacher");
      const content = await authorOwnedContent(owner);
      const actor = await signUp(role);

      const startRes = await app.request(
        authRequest(
          `/api/v1/worksheets/${content.worksheetId}/submissions`,
          "POST",
          actor.token,
        ),
        undefined,
        env,
      );
      expect(startRes.status).toBe(201);
      const startBody = await startRes.json<{ userId: string }>();
      expect(startBody.userId).toBe(actor.userId);

      const answerPath =
        `/api/v1/worksheets/${content.worksheetId}/questions/` +
        `${content.questionId}/answer`;
      const answerRes = await app.request(
        authRequest(answerPath, "POST", actor.token, {
          answers: [{ slotId: content.slotId, answerText: "Answer" }],
        }),
        undefined,
        env,
      );
      expect(answerRes.status).toBe(201);

      const { results } = await env.DB.prepare(
        "SELECT user_id FROM worksheet_submission WHERE worksheet_id = ?",
      )
        .bind(content.worksheetId)
        .all<{ user_id: string }>();
      expect(results.map((row) => row.user_id)).toEqual([actor.userId]);
    },
  );

  test("returns 401 without a session", async () => {
    const requests: Array<[string, string, unknown]> = [
      ["GET", "/api/v1/worksheets", undefined],
      ["POST", "/api/v1/tracks", { title: "No auth" }],
      ["GET", "/api/v1/users", undefined],
      [
        "PUT",
        "/api/v1/badge-settings",
        {
          completionBadgeId: "a",
          silverBadgeId: "b",
          goldBadgeId: "c",
        },
      ],
    ];

    for (const [method, path, body] of requests) {
      const res = await app.request(
        jsonRequest(path, method, body),
        undefined,
        env,
      );
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });

  test("documents role rules in the OpenAPI descriptions", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);

    const spec = await res.json<{
      paths: Record<
        string,
        Record<string, { description?: string } | undefined>
      >;
    }>();
    const description = (path: string, method: string) =>
      (spec.paths[path]?.[method]?.description ?? "").toLowerCase();

    expect(description("/api/v1/users", "get")).toContain("admin");
    expect(description("/api/v1/badges", "post")).toContain("admin");
    expect(description("/api/v1/badge-settings", "put")).toContain("admin");
    expect(description("/api/v1/worksheets", "post")).toContain("teacher");
    expect(description("/api/v1/units", "post")).toContain("teacher");
    expect(description("/api/v1/tracks", "post")).toContain("teacher");
  });
});
