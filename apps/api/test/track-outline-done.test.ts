import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

type Track = { id: string; title: string };

type Unit = { id: string; title: string };

type Worksheet = { id: string; title: string };

type OutlineWorksheet = {
  id: string;
  title: string;
  isDone: boolean;
};

type TrackOutline = {
  trackId: string;
  trackTitle: string;
  units: Array<{
    id: string;
    title: string;
    worksheets: OutlineWorksheet[];
  }>;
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

// Request the latest track outline for the given bearer token.
function getLatest(token: string) {
  return app.request(
    authRequest("/api/v1/tracks/assignments/latest", "GET", token),
    undefined,
    env,
  );
}

// Create one track, one unit, one worksheet, and one assignment.
async function createOutline(token: string) {
  const trackRes = await app.request(
    authRequest("/api/v1/tracks", "POST", token, { title: "Math" }),
    undefined,
    env,
  );
  expect(trackRes.status, "POST /api/v1/tracks must create").toBe(201);
  const track = await trackRes.json<Track>();

  const unitRes = await app.request(
    authRequest("/api/v1/units", "POST", token, { title: "Fractions" }),
    undefined,
    env,
  );
  expect(unitRes.status, "POST /api/v1/units must create").toBe(201);
  const unit = await unitRes.json<Unit>();

  const linkRes = await app.request(
    authRequest(`/api/v1/tracks/${track.id}/units`, "POST", token, {
      unitId: unit.id,
    }),
    undefined,
    env,
  );
  expect(linkRes.status, "POST /api/v1/tracks/:id/units must link").toBe(201);

  const worksheetRes = await app.request(
    authRequest("/api/v1/worksheets", "POST", token, {
      title: "Add fractions",
      unitId: unit.id,
    }),
    undefined,
    env,
  );
  expect(
    worksheetRes.status,
    "POST /api/v1/worksheets must create",
  ).toBe(201);
  const worksheet = await worksheetRes.json<Worksheet>();

  const assignmentRes = await app.request(
    authRequest("/api/v1/tracks/assignments", "POST", token, {
      trackId: track.id,
    }),
    undefined,
    env,
  );
  expect(
    assignmentRes.status,
    "POST /api/v1/tracks/assignments must create",
  ).toBe(201);

  return { track, unit, worksheet };
}

// Insert one submission with the given status for one learner.
async function createSubmission(
  worksheetId: string,
  userId: string,
  status: string,
) {
  const id = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO worksheet_submission " +
      "(id, worksheet_id, user_id, status) VALUES (?, ?, ?, ?)",
  )
    .bind(id, worksheetId, userId, status)
    .run();
  return id;
}

describe("GET /api/v1/tracks/assignments/latest worksheet isDone", () => {
  test("returns false for a worksheet without a submission", async () => {
    const user = await signUp();
    const { worksheet } = await createOutline(user.token);

    const res = await getLatest(user.token);
    expect(res.status).toBe(200);
    const body = await res.json<TrackOutline>();

    expect(body.units[0].worksheets).toEqual([
      { id: worksheet.id, title: "Add fractions", isDone: false },
    ]);
  });

  test("returns false for an in-progress submission", async () => {
    const user = await signUp();
    const { worksheet } = await createOutline(user.token);
    await createSubmission(worksheet.id, user.userId, "in_progress");

    const res = await getLatest(user.token);
    expect(res.status).toBe(200);
    const body = await res.json<TrackOutline>();

    expect(body.units[0].worksheets[0].isDone).toBe(false);
  });

  test("returns true for a submitted submission", async () => {
    const user = await signUp();
    const { worksheet } = await createOutline(user.token);
    await createSubmission(worksheet.id, user.userId, "submitted");

    const res = await getLatest(user.token);
    expect(res.status).toBe(200);
    const body = await res.json<TrackOutline>();

    expect(body.units[0].worksheets[0].isDone).toBe(true);
  });

  test("returns true for a graded submission", async () => {
    const user = await signUp();
    const { worksheet } = await createOutline(user.token);
    await createSubmission(worksheet.id, user.userId, "graded");

    const res = await getLatest(user.token);
    expect(res.status).toBe(200);
    const body = await res.json<TrackOutline>();

    expect(body.units[0].worksheets[0].isDone).toBe(true);
  });

  test("keeps the learner flag when another user has a submission", async () => {
    const learner = await signUp();
    const other = await signUp();
    const { worksheet } = await createOutline(learner.token);
    await createSubmission(worksheet.id, learner.userId, "in_progress");
    await createSubmission(worksheet.id, other.userId, "graded");

    const res = await getLatest(learner.token);
    expect(res.status).toBe(200);
    const body = await res.json<TrackOutline>();

    expect(body.units[0].worksheets[0].isDone).toBe(false);
  });

  test("documents isDone in the TrackOutlineWorksheet schema", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);
    const spec = await res.json<{
      components: {
        schemas: {
          TrackOutlineWorksheet?: {
            properties?: Record<string, unknown>;
          };
        };
      };
    }>();

    const schema = spec.components.schemas.TrackOutlineWorksheet;
    expect(schema).toBeDefined();
    expect(schema?.properties).toHaveProperty("isDone");
  });
});
