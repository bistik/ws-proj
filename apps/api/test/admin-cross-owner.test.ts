import { env } from "cloudflare:test";
import { afterEach, describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";
const originalFetch = globalThis.fetch;

type Role = "user" | "teacher" | "admin";

type Account = {
  token: string;
  userId: string;
  name: string;
  email: string;
};

type Question = {
  id: string;
  worksheetId: string;
  position: number;
  questionType: string;
  promptText: string | null;
  options: Array<{
    id: string;
    label: string;
    position: number;
    isCorrect?: boolean;
  }>;
  answerSlots: Array<{
    id: string;
    slotIndex: number;
    slotLabel: string | null;
    expectedAnswer?: string | null;
  }>;
};

type OwnerContent = {
  track: { id: string; userId: string };
  unit: { id: string; userId: string };
  worksheet: { id: string; userId: string };
  shortQuestion: Question;
  choiceQuestion: Question;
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

async function signUp(role: Role, name: string): Promise<Account> {
  const email = `admin-cross-${role}-${crypto.randomUUID()}@example.com`;
  const res = await app.request(
    jsonRequest("/api/auth/sign-up/email", "POST", {
      name,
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
  return {
    token: body.token,
    userId: body.user.id,
    name,
    email,
  };
}

async function mutualFollow(requester: Account, addressee: Account) {
  const pendingRes = await app.request(
    authRequest("/api/v1/follows", "POST", requester.token, {
      addresseeId: addressee.userId,
    }),
    undefined,
    env,
  );
  expect(pendingRes.status, "POST /api/v1/follows").toBe(201);
  const pending = await pendingRes.json<{ id: string }>();
  const acceptRes = await app.request(
    authRequest(`/api/v1/follows/${pending.id}`, "PATCH", addressee.token, {
      accepted: true,
    }),
    undefined,
    env,
  );
  expect(acceptRes.status, "PATCH /api/v1/follows/{id}").toBe(200);
}

async function createTrack(token: string, title: string) {
  const res = await app.request(
    authRequest("/api/v1/tracks", "POST", token, { title }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/tracks must create the track").toBe(201);
  return res.json<{ id: string; userId: string }>();
}

async function createUnit(token: string, title: string) {
  const res = await app.request(
    authRequest("/api/v1/units", "POST", token, { title }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/units must create the unit").toBe(201);
  return res.json<{ id: string; userId: string }>();
}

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
  expect(
    res.status,
    "POST /api/v1/worksheets must create the worksheet",
  ).toBe(201);
  return res.json<{ id: string; userId: string }>();
}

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
        promptText: "Name the capital of France",
        answerSlots: [
          {
            slotIndex: 1,
            slotLabel: "City",
            expectedAnswer: "Paris",
          },
        ],
      },
    ),
    undefined,
    env,
  );
  expect(
    res.status,
    "POST /worksheets/{id}/questions must create the question",
  ).toBe(201);
  return res.json<Question>();
}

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
        promptText: "Pick the even number",
        options: [
          { label: "1", position: 1, isCorrect: false },
          { label: "2", position: 2, isCorrect: true },
          { label: "3", position: 3, isCorrect: false },
        ],
      },
    ),
    undefined,
    env,
  );
  expect(
    res.status,
    "POST /worksheets/{id}/questions must create the question",
  ).toBe(201);
  return res.json<Question>();
}

async function createOwnerContent(owner: Account): Promise<OwnerContent> {
  const track = await createTrack(owner.token, "Owner track");
  const unit = await createUnit(owner.token, "Owner unit");
  const linkRes = await app.request(
    authRequest(`/api/v1/units/${unit.id}`, "PATCH", owner.token, {
      trackId: track.id,
    }),
    undefined,
    env,
  );
  expect(linkRes.status, "owner must link the unit to the track").toBe(200);
  const worksheet = await createWorksheet(
    owner.token,
    "Owner worksheet",
    unit.id,
  );
  const shortQuestion = await createShortTextQuestion(
    owner.token,
    worksheet.id,
    1,
  );
  const choiceQuestion = await createChoiceQuestion(
    owner.token,
    worksheet.id,
    2,
  );
  return { track, unit, worksheet, shortQuestion, choiceQuestion };
}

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
  expect(
    res.status,
    "POST /worksheets/{id}/submissions must start the submission",
  ).toBe(201);
  return res.json<{ id: string; userId: string }>();
}

async function readRow(
  table: string,
  id: string,
): Promise<{ user_id?: string; deleted_at?: number | null } | null> {
  return env.DB.prepare(`SELECT * FROM ${table} WHERE id = ?`)
    .bind(id)
    .first<{ user_id?: string; deleted_at?: number | null }>();
}

function installOpenAiMock(question: unknown) {
  const content = JSON.stringify(question);
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        id: "chatcmpl-test",
        object: "chat.completion",
        created: 1,
        model: "gpt-test",
        choices: [
          {
            index: 0,
            message: { role: "assistant", content, refusal: null },
            finish_reason: "stop",
          },
        ],
        usage: {
          prompt_tokens: 20,
          completion_tokens: 10,
          total_tokens: 30,
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    )) as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("admin cross-owner access", () => {
  test("lets an admin list and open another teacher's content and submissions", async () => {
    const owner = await signUp("teacher", "Owner Teacher");
    const admin = await signUp("admin", "Admin User");
    const learner = await signUp("user", "Learner User");
    const content = await createOwnerContent(owner);
    const submission = await startSubmission(learner.token, content.worksheet.id);

    const tracksRes = await app.request(
      authRequest("/api/v1/tracks?limit=100", "GET", admin.token),
      undefined,
      env,
    );
    expect(tracksRes.status).toBe(200);
    const tracksBody = await tracksRes.json<{
      tracks: Array<{ id: string; userId: string }>;
    }>();
    expect(tracksBody.tracks.map((row) => row.id)).toContain(content.track.id);

    const trackRes = await app.request(
      authRequest(`/api/v1/tracks/${content.track.id}`, "GET", admin.token),
      undefined,
      env,
    );
    expect(trackRes.status).toBe(200);
    expect((await trackRes.json<{ userId: string }>()).userId).toBe(
      owner.userId,
    );

    const trackUnitsRes = await app.request(
      authRequest(
        `/api/v1/tracks/${content.track.id}/units`,
        "GET",
        admin.token,
      ),
      undefined,
      env,
    );
    expect(trackUnitsRes.status).toBe(200);
    const trackUnitsBody = await trackUnitsRes.json<{
      units: Array<{ id: string }>;
    }>();
    expect(trackUnitsBody.units.map((row) => row.id)).toContain(
      content.unit.id,
    );

    const unitsRes = await app.request(
      authRequest("/api/v1/units?limit=100", "GET", admin.token),
      undefined,
      env,
    );
    expect(unitsRes.status).toBe(200);
    const unitsBody = await unitsRes.json<{ units: Array<{ id: string }> }>();
    expect(unitsBody.units.map((row) => row.id)).toContain(content.unit.id);

    const unitRes = await app.request(
      authRequest(`/api/v1/units/${content.unit.id}`, "GET", admin.token),
      undefined,
      env,
    );
    expect(unitRes.status).toBe(200);
    expect((await unitRes.json<{ userId: string }>()).userId).toBe(
      owner.userId,
    );

    const worksheetsRes = await app.request(
      authRequest("/api/v1/worksheets?limit=100", "GET", admin.token),
      undefined,
      env,
    );
    expect(worksheetsRes.status).toBe(200);
    const worksheetsBody = await worksheetsRes.json<{
      worksheets: Array<{ id: string }>;
    }>();
    expect(worksheetsBody.worksheets.map((row) => row.id)).toContain(
      content.worksheet.id,
    );

    const worksheetRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${content.worksheet.id}`,
        "GET",
        admin.token,
      ),
      undefined,
      env,
    );
    expect(worksheetRes.status).toBe(200);
    expect((await worksheetRes.json<{ userId: string }>()).userId).toBe(
      owner.userId,
    );

    const questionsRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${content.worksheet.id}/questions`,
        "GET",
        admin.token,
      ),
      undefined,
      env,
    );
    expect(questionsRes.status).toBe(200);
    const questionsBody = await questionsRes.json<{ questions: Question[] }>();
    const short = questionsBody.questions.find(
      (row) => row.id === content.shortQuestion.id,
    );
    expect(short?.answerSlots[0]?.expectedAnswer).toBe("Paris");
    const choice = questionsBody.questions.find(
      (row) => row.id === content.choiceQuestion.id,
    );
    expect(
      choice?.options.find((option) => option.label === "2")?.isCorrect,
    ).toBe(true);

    const questionRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${content.worksheet.id}/questions/${content.shortQuestion.id}`,
        "GET",
        admin.token,
      ),
      undefined,
      env,
    );
    expect(questionRes.status).toBe(200);
    const questionBody = await questionRes.json<Question>();
    expect(questionBody.answerSlots[0]?.expectedAnswer).toBe("Paris");

    const submissionsRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${content.worksheet.id}/submissions?limit=100`,
        "GET",
        admin.token,
      ),
      undefined,
      env,
    );
    expect(submissionsRes.status).toBe(200);
    const submissionsBody = await submissionsRes.json<{
      submissions: Array<{ id: string; userId: string }>;
    }>();
    expect(submissionsBody.submissions.map((row) => row.id)).toContain(
      submission.id,
    );

    const submissionRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${content.worksheet.id}/submissions/${submission.id}`,
        "GET",
        admin.token,
      ),
      undefined,
      env,
    );
    expect(submissionRes.status).toBe(200);
    expect((await submissionRes.json<{ id: string }>()).id).toBe(
      submission.id,
    );
  });

  test("lets an admin update and publish another owner's content and keeps the owner", async () => {
    const owner = await signUp("teacher", "Update Owner");
    const admin = await signUp("admin", "Update Admin");
    const content = await createOwnerContent(owner);

    const trackRes = await app.request(
      authRequest(
        `/api/v1/tracks/${content.track.id}`,
        "PATCH",
        admin.token,
        { title: "Admin updated track" },
      ),
      undefined,
      env,
    );
    expect(trackRes.status).toBe(200);
    expect((await trackRes.json<{ userId: string }>()).userId).toBe(
      owner.userId,
    );

    const unitRes = await app.request(
      authRequest(`/api/v1/units/${content.unit.id}`, "PATCH", admin.token, {
        title: "Admin updated unit",
      }),
      undefined,
      env,
    );
    expect(unitRes.status).toBe(200);
    expect((await unitRes.json<{ userId: string }>()).userId).toBe(
      owner.userId,
    );

    const worksheetRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${content.worksheet.id}`,
        "PATCH",
        admin.token,
        { title: "Admin updated worksheet" },
      ),
      undefined,
      env,
    );
    expect(worksheetRes.status).toBe(200);
    expect((await worksheetRes.json<{ userId: string }>()).userId).toBe(
      owner.userId,
    );

    const questionRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${content.worksheet.id}/questions/${content.shortQuestion.id}`,
        "PATCH",
        admin.token,
        { promptText: "Admin updated question" },
      ),
      undefined,
      env,
    );
    expect(questionRes.status).toBe(200);

    const publishRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${content.worksheet.id}`,
        "PATCH",
        admin.token,
        { isPublished: true },
      ),
      undefined,
      env,
    );
    expect(publishRes.status).toBe(200);
    const published = await publishRes.json<{
      isPublished: boolean;
      userId: string;
    }>();
    expect(published.isPublished).toBe(true);
    expect(published.userId).toBe(owner.userId);

    for (const [table, id] of [
      ["track", content.track.id],
      ["unit", content.unit.id],
      ["worksheet", content.worksheet.id],
    ] as const) {
      const row = await readRow(table, id);
      expect(row?.user_id, `${table} owner must stay unchanged`).toBe(
        owner.userId,
      );
    }
  });

  test("lets an admin delete another owner's content and keeps the owner", async () => {
    const owner = await signUp("teacher", "Delete Owner");
    const admin = await signUp("admin", "Delete Admin");
    const content = await createOwnerContent(owner);

    const deleteQuestionRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${content.worksheet.id}/questions/${content.shortQuestion.id}`,
        "DELETE",
        admin.token,
      ),
      undefined,
      env,
    );
    expect(deleteQuestionRes.status).toBe(204);

    const deleteWorksheetRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${content.worksheet.id}`,
        "DELETE",
        admin.token,
      ),
      undefined,
      env,
    );
    expect(deleteWorksheetRes.status).toBe(204);

    const deleteUnitRes = await app.request(
      authRequest(`/api/v1/units/${content.unit.id}`, "DELETE", admin.token),
      undefined,
      env,
    );
    expect(deleteUnitRes.status).toBe(204);

    const deleteTrackRes = await app.request(
      authRequest(`/api/v1/tracks/${content.track.id}`, "DELETE", admin.token),
      undefined,
      env,
    );
    expect(deleteTrackRes.status).toBe(204);

    for (const [table, id] of [
      ["track", content.track.id],
      ["unit", content.unit.id],
      ["worksheet", content.worksheet.id],
    ] as const) {
      const row = await readRow(table, id);
      expect(row?.user_id, `${table} owner must stay unchanged`).toBe(
        owner.userId,
      );
      expect(typeof row?.deleted_at, `${table} must be soft-deleted`).toBe(
        "number",
      );
    }

    const questionRow = await readRow("question", content.shortQuestion.id);
    expect(typeof questionRow?.deleted_at).toBe("number");
    const worksheetRow = await readRow("worksheet", content.worksheet.id);
    expect(worksheetRow?.user_id).toBe(owner.userId);
  });

  test("shows all owners' worksheets with submissions in the admin list", async () => {
    const admin = await signUp("admin", "Submissions Admin");
    const ownerA = await signUp("teacher", "Owner Alpha");
    const ownerB = await signUp("teacher", "Owner Beta");
    const worksheetA = await createWorksheet(ownerA.token, "Alpha Quiz");
    const worksheetB = await createWorksheet(ownerB.token, "Beta Quiz");
    await startSubmission(ownerA.token, worksheetA.id);
    await startSubmission(ownerB.token, worksheetB.id);

    const res = await app.request(
      authRequest(
        "/api/v1/worksheets?hasSubmissions=true&order=latest_submission&limit=100",
        "GET",
        admin.token,
      ),
      undefined,
      env,
    );
    expect(res.status).toBe(200);
    const body = await res.json<{
      worksheets: Array<{
        id: string;
        submissionCount: number;
      }>;
    }>();
    const ids = body.worksheets.map((row) => row.id);
    expect(ids).toContain(worksheetA.id);
    expect(ids).toContain(worksheetB.id);
    const rowA = body.worksheets.find((row) => row.id === worksheetA.id);
    const rowB = body.worksheets.find((row) => row.id === worksheetB.id);
    expect(rowA?.submissionCount).toBeGreaterThanOrEqual(1);
    expect(rowB?.submissionCount).toBeGreaterThanOrEqual(1);
  });

  test("includes owner name and email in admin list responses", async () => {
    const owner = await signUp("teacher", "Visible Owner");
    const admin = await signUp("admin", "List Admin");
    const content = await createOwnerContent(owner);

    const tracksRes = await app.request(
      authRequest("/api/v1/tracks?limit=100", "GET", admin.token),
      undefined,
      env,
    );
    expect(tracksRes.status).toBe(200);
    const tracksBody = await tracksRes.json<{
      tracks: Array<{
        id: string;
        userId: string;
        ownerName: string;
        ownerEmail: string;
      }>;
    }>();
    const trackRow = tracksBody.tracks.find(
      (row) => row.id === content.track.id,
    );
    expect(trackRow).toMatchObject({
      userId: owner.userId,
      ownerName: owner.name,
      ownerEmail: owner.email,
    });

    const unitsRes = await app.request(
      authRequest("/api/v1/units?limit=100", "GET", admin.token),
      undefined,
      env,
    );
    expect(unitsRes.status).toBe(200);
    const unitsBody = await unitsRes.json<{
      units: Array<{
        id: string;
        userId: string;
        ownerName: string;
        ownerEmail: string;
      }>;
    }>();
    const unitRow = unitsBody.units.find((row) => row.id === content.unit.id);
    expect(unitRow).toMatchObject({
      userId: owner.userId,
      ownerName: owner.name,
      ownerEmail: owner.email,
    });

    const worksheetsRes = await app.request(
      authRequest("/api/v1/worksheets?limit=100", "GET", admin.token),
      undefined,
      env,
    );
    expect(worksheetsRes.status).toBe(200);
    const worksheetsBody = await worksheetsRes.json<{
      worksheets: Array<{
        id: string;
        userId: string;
        ownerName: string;
        ownerEmail: string;
      }>;
    }>();
    const worksheetRow = worksheetsBody.worksheets.find(
      (row) => row.id === content.worksheet.id,
    );
    expect(worksheetRow).toMatchObject({
      userId: owner.userId,
      ownerName: owner.name,
      ownerEmail: owner.email,
    });
  });

  test("filters admin lists by owner id and keeps other roles scoped", async () => {
    const owner = await signUp("teacher", "Filter Owner");
    const other = await signUp("teacher", "Filter Other");
    const admin = await signUp("admin", "Filter Admin");
    const content = await createOwnerContent(owner);
    const otherContent = await createOwnerContent(other);

    const tracksRes = await app.request(
      authRequest(
        `/api/v1/tracks?limit=100&userId=${owner.userId}`,
        "GET",
        admin.token,
      ),
      undefined,
      env,
    );
    expect(tracksRes.status).toBe(200);
    const tracksBody = await tracksRes.json<{
      tracks: Array<{ id: string; userId: string }>;
    }>();
    expect(
      tracksBody.tracks.every((row) => row.userId === owner.userId),
    ).toBe(true);
    expect(tracksBody.tracks.map((row) => row.id)).toContain(content.track.id);
    expect(tracksBody.tracks.map((row) => row.id)).not.toContain(
      otherContent.track.id,
    );

    const unitsRes = await app.request(
      authRequest(
        `/api/v1/units?limit=100&userId=${owner.userId}`,
        "GET",
        admin.token,
      ),
      undefined,
      env,
    );
    expect(unitsRes.status).toBe(200);
    const unitsBody = await unitsRes.json<{
      units: Array<{ id: string; userId: string }>;
    }>();
    expect(unitsBody.units.every((row) => row.userId === owner.userId)).toBe(
      true,
    );
    expect(unitsBody.units.map((row) => row.id)).toContain(content.unit.id);
    expect(unitsBody.units.map((row) => row.id)).not.toContain(
      otherContent.unit.id,
    );

    const scopedRes = await app.request(
      authRequest(
        `/api/v1/units?limit=100&userId=${owner.userId}`,
        "GET",
        other.token,
      ),
      undefined,
      env,
    );
    expect(scopedRes.status).toBe(200);
    const scopedBody = await scopedRes.json<{ units: unknown[]; total: number }>();
    expect(scopedBody.units).toHaveLength(0);
    expect(scopedBody.total).toBe(0);
  });

  test("keeps teacher and user rows scoped to their owner", async () => {
    const owner = await signUp("teacher", "Scoped Owner");
    const content = await createOwnerContent(owner);

    for (const role of ["teacher", "user"] as const) {
      const actor = await signUp(role, `Scoped ${role}`);
      const ownTrack =
        role === "teacher"
          ? await createTrack(actor.token, "Actor own track")
          : null;
      const ownUnit =
        role === "teacher"
          ? await createUnit(actor.token, "Actor own unit")
          : null;
      const ownWorksheet =
        role === "teacher"
          ? await createWorksheet(actor.token, "Actor own worksheet")
          : null;

      const tracksRes = await app.request(
        authRequest("/api/v1/tracks?limit=100", "GET", actor.token),
        undefined,
        env,
      );
      expect(tracksRes.status).toBe(200);
      const tracksBody = await tracksRes.json<{
        tracks: Array<{ id: string; userId: string }>;
      }>();
      expect(tracksBody.tracks.every((row) => row.userId === actor.userId)).toBe(
        true,
      );
      expect(tracksBody.tracks.map((row) => row.id)).not.toContain(
        content.track.id,
      );
      if (ownTrack) {
        expect(tracksBody.tracks.map((row) => row.id)).toContain(ownTrack.id);
      }

      const unitsRes = await app.request(
        authRequest("/api/v1/units?limit=100", "GET", actor.token),
        undefined,
        env,
      );
      expect(unitsRes.status).toBe(200);
      const unitsBody = await unitsRes.json<{
        units: Array<{ id: string; userId: string }>;
      }>();
      expect(unitsBody.units.every((row) => row.userId === actor.userId)).toBe(
        true,
      );
      expect(unitsBody.units.map((row) => row.id)).not.toContain(
        content.unit.id,
      );
      if (ownUnit) {
        expect(unitsBody.units.map((row) => row.id)).toContain(ownUnit.id);
      }

      const worksheetsRes = await app.request(
        authRequest("/api/v1/worksheets?limit=100", "GET", actor.token),
        undefined,
        env,
      );
      expect(worksheetsRes.status).toBe(200);
      const worksheetsBody = await worksheetsRes.json<{
        worksheets: Array<{ id: string; userId: string }>;
      }>();
      expect(
        worksheetsBody.worksheets.every((row) => row.userId === actor.userId),
      ).toBe(true);
      expect(worksheetsBody.worksheets.map((row) => row.id)).not.toContain(
        content.worksheet.id,
      );
      if (ownWorksheet) {
        expect(worksheetsBody.worksheets.map((row) => row.id)).toContain(
          ownWorksheet.id,
        );
      }

      for (const path of [
        `/api/v1/tracks/${content.track.id}`,
        `/api/v1/units/${content.unit.id}`,
        `/api/v1/worksheets/${content.worksheet.id}`,
      ]) {
        const res = await app.request(
          authRequest(path, "GET", actor.token),
          undefined,
          env,
        );
        expect(res.status, `${role} GET ${path}`).toBe(404);
      }
    }
  });

  test("rejects every submission write from an admin", async () => {
    const owner = await signUp("teacher", "Submission Owner");
    const admin = await signUp("admin", "Submission Admin");
    const content = await createOwnerContent(owner);

    const startRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${content.worksheet.id}/submissions`,
        "POST",
        admin.token,
      ),
      undefined,
      env,
    );
    const answerRes = await app.request(
      authRequest(
        `/api/v1/worksheets/${content.worksheet.id}/questions/${content.shortQuestion.id}/answer`,
        "POST",
        admin.token,
        {
          answers: [
            {
              slotId: content.shortQuestion.answerSlots[0].id,
              answerText: "Paris",
            },
          ],
        },
      ),
      undefined,
      env,
    );

    expect([startRes.status, answerRes.status]).toEqual([403, 403]);
    const { results } = await env.DB.prepare(
      "SELECT id FROM worksheet_submission WHERE worksheet_id = ? AND user_id = ?",
    )
      .bind(content.worksheet.id, admin.userId)
      .all<{ id: string }>();
    expect(results).toEqual([]);
  });

  test("lets an admin list and change assignments for another owner's track", async () => {
    const owner = await signUp("teacher", "Assignment Owner");
    const admin = await signUp("admin", "Assignment Admin");
    const learner = await signUp("user", "First Learner");
    const secondLearner = await signUp("user", "Second Learner");
    await mutualFollow(owner, learner);
    const track = await createTrack(owner.token, "Owner assignment track");

    const existingRes = await app.request(
      authRequest(
        `/api/v1/tracks/${track.id}/assignments`,
        "POST",
        owner.token,
        { userId: learner.userId },
      ),
      undefined,
      env,
    );
    expect(existingRes.status).toBe(201);
    const existing = await existingRes.json<{ id: string }>();

    const listRes = await app.request(
      authRequest(
        `/api/v1/tracks/${track.id}/assignments?limit=100`,
        "GET",
        admin.token,
      ),
      undefined,
      env,
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json<{
      assignments: Array<{
        id: string;
        userId: string;
        userName: string;
        userEmail: string;
      }>;
    }>();
    expect(listBody.assignments.map((row) => row.id)).toContain(existing.id);

    const createRes = await app.request(
      authRequest(
        `/api/v1/tracks/${track.id}/assignments`,
        "POST",
        admin.token,
        { userId: secondLearner.userId },
      ),
      undefined,
      env,
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json<{
      id: string;
      userId: string;
      userName: string;
      userEmail: string;
    }>();
    expect(created).toMatchObject({
      userId: secondLearner.userId,
      userName: secondLearner.name,
      userEmail: secondLearner.email,
    });

    const afterCreateRes = await app.request(
      authRequest(
        `/api/v1/tracks/${track.id}/assignments?limit=100`,
        "GET",
        admin.token,
      ),
      undefined,
      env,
    );
    expect(afterCreateRes.status).toBe(200);
    const afterCreateBody = await afterCreateRes.json<{
      assignments: Array<{ id: string; userId: string }>;
    }>();
    expect(
      afterCreateBody.assignments.find((row) => row.id === created.id)?.userId,
    ).toBe(secondLearner.userId);

    const deleteRes = await app.request(
      authRequest(
        `/api/v1/tracks/${track.id}/assignments/${created.id}`,
        "DELETE",
        admin.token,
      ),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const afterDeleteRes = await app.request(
      authRequest(
        `/api/v1/tracks/${track.id}/assignments?limit=100`,
        "GET",
        admin.token,
      ),
      undefined,
      env,
    );
    expect(afterDeleteRes.status).toBe(200);
    const afterDeleteBody = await afterDeleteRes.json<{
      assignments: Array<{ id: string }>;
    }>();
    expect(afterDeleteBody.assignments.map((row) => row.id)).not.toContain(
      created.id,
    );

    const assignmentRow = await readRow("track_assignment", created.id);
    expect(assignmentRow?.user_id).toBe(secondLearner.userId);
    expect(typeof assignmentRow?.deleted_at).toBe("number");
    const trackRow = await readRow("track", track.id);
    expect(trackRow?.user_id).toBe(owner.userId);
  });

  test("lets an admin remix another owner's question", async () => {
    const owner = await signUp("teacher", "Remix Owner");
    const admin = await signUp("admin", "Remix Admin");
    const worksheet = await createWorksheet(owner.token, "Remix worksheet");
    const source = await createShortTextQuestion(
      owner.token,
      worksheet.id,
      1,
    );
    installOpenAiMock({
      questionType: "short_text",
      promptText: "Name the capital of Spain",
      answerSlots: [
        {
          slotIndex: 1,
          slotLabel: "City",
          expectedAnswer: "Madrid",
          answerFormat: "text",
          fieldSize: "medium",
        },
      ],
    });

    const res = await app.request(
      authRequest(
        `/api/v1/worksheets/${worksheet.id}/questions/${source.id}/remix`,
        "POST",
        admin.token,
        {},
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<Question>();
    expect(body.id).not.toBe(source.id);
    expect(body.worksheetId).toBe(worksheet.id);
    expect(body.promptText).toBe("Name the capital of Spain");
    const worksheetRow = await readRow("worksheet", worksheet.id);
    expect(worksheetRow?.user_id).toBe(owner.userId);
  });
});
