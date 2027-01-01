import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Tests for the badge earning endpoints of issue #125. The API has no
// write endpoint for earns, so the tests insert rows into
// badge_earning directly.

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

// Shape of one earn row in the history response.
type BadgeEarning = {
  id: string;
  badgeId: string;
  earnedAt: string;
  worksheetSubmissionId: string | null;
};

// Shape of the history response.
type HistoryResponse = {
  badgeEarnings: BadgeEarning[];
  page: number;
  limit: number;
  total: number;
};

// Shape of one row in the summary response.
type BadgeSummary = {
  id: string;
  title: string;
  url: string;
  count: number;
  firstEarnedAt: string;
  lastEarnedAt: string;
};

// Shape of the summary response.
type SummaryResponse = {
  badges: BadgeSummary[];
  page: number;
  limit: number;
  total: number;
};

// Convert a unix timestamp in seconds to an ISO date string.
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
    .bind("admin", body.user.id)
    .run();
  return { token: body.token, userId: body.user.id };
}

// Small 1x1 PNG file for multipart badge create requests.
const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function pngFile() {
  const bytes = Uint8Array.from(atob(PNG_BASE64), (char) => char.charCodeAt(0));
  return new File([bytes], "badge.png", { type: "image/png" });
}

// Create one badge for the given user. Return the response body.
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
  return res.json<BadgeSummary & { createdBy: string | null }>();
}

// Insert one badge earning directly into the database. See issue #125
// for the columns.
async function insertBadgeEarning(
  userId: string,
  badgeId: string,
  earnedAt: number,
  id = crypto.randomUUID(),
) {
  await env.DB.prepare(
    "INSERT INTO badge_earning " +
      "(id, user_id, badge_id, worksheet_submission_id, earned_at) " +
      "VALUES (?, ?, ?, null, ?)",
  )
    .bind(id, userId, badgeId, earnedAt)
    .run();
  return id;
}

describe("badge earnings", () => {
  test("rejects unauthenticated requests with 401", async () => {
    const paths = [
      "/api/v1/badge-earnings",
      "/api/v1/badge-earnings/summary",
    ];

    for (const path of paths) {
      const res = await app.request(jsonRequest(path, "GET"), undefined, env);
      expect(res.status, path).toBe(401);
      // Every error body is JSON, so a client can always parse it.
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(await res.json()).toEqual({ error: "Unauthorized" });
    }
  });

  test("lists the earn history in the requested order with pagination", async () => {
    const user = await signUp();
    const badge = await createBadge(user.token, "Gold star");
    const base = 1_700_000_000;
    const ids: string[] = [];
    for (let i = 0; i < 12; i++) {
      ids.push(await insertBadgeEarning(user.userId, badge.id, base + i));
    }

    const first = await app.request(
      authRequest("/api/v1/badge-earnings?order=asc", "GET", user.token),
      undefined,
      env,
    );
    expect(first.status).toBe(200);
    const firstBody = await first.json<HistoryResponse>();
    expect(firstBody.page).toBe(1);
    expect(firstBody.limit).toBe(10);
    expect(firstBody.total).toBe(12);
    expect(firstBody.badgeEarnings).toHaveLength(10);
    expect(firstBody.badgeEarnings.map((row) => row.earnedAt)).toEqual(
      Array.from({ length: 10 }, (_, i) => iso(base + i)),
    );
    expect(firstBody.badgeEarnings[0]).toEqual({
      id: ids[0],
      badgeId: badge.id,
      earnedAt: iso(base),
      worksheetSubmissionId: null,
    });

    const second = await app.request(
      authRequest("/api/v1/badge-earnings?order=asc&page=2", "GET", user.token),
      undefined,
      env,
    );
    expect(second.status).toBe(200);
    const secondBody = await second.json<HistoryResponse>();
    expect(secondBody.page).toBe(2);
    expect(secondBody.total).toBe(12);
    expect(secondBody.badgeEarnings).toHaveLength(2);
    expect(secondBody.badgeEarnings.map((row) => row.earnedAt)).toEqual(
      Array.from({ length: 2 }, (_, i) => iso(base + 10 + i)),
    );

    const desc = await app.request(
      authRequest("/api/v1/badge-earnings?order=desc", "GET", user.token),
      undefined,
      env,
    );
    expect(desc.status).toBe(200);
    const descBody = await desc.json<HistoryResponse>();
    expect(descBody.total).toBe(12);
    expect(descBody.badgeEarnings[0].earnedAt).toBe(iso(base + 11));
  });

  test("breaks the history order ties with the id", async () => {
    const user = await signUp();
    const badge = await createBadge(user.token, "Gold star");
    const at = 1_700_000_000;
    await insertBadgeEarning(user.userId, badge.id, at, "earn-a");
    await insertBadgeEarning(user.userId, badge.id, at, "earn-b");

    const asc = await app.request(
      authRequest("/api/v1/badge-earnings?order=asc", "GET", user.token),
      undefined,
      env,
    );
    expect(asc.status).toBe(200);
    const ascBody = await asc.json<HistoryResponse>();
    expect(ascBody.badgeEarnings.map((row) => row.id)).toEqual([
      "earn-a",
      "earn-b",
    ]);

    const desc = await app.request(
      authRequest("/api/v1/badge-earnings?order=desc", "GET", user.token),
      undefined,
      env,
    );
    expect(desc.status).toBe(200);
    const descBody = await desc.json<HistoryResponse>();
    expect(descBody.badgeEarnings.map((row) => row.id)).toEqual([
      "earn-b",
      "earn-a",
    ]);
  });

  test("filters the history by badgeId and adjusts the total", async () => {
    const user = await signUp();
    const gold = await createBadge(user.token, "Gold star");
    const silver = await createBadge(user.token, "Silver star");
    await insertBadgeEarning(user.userId, gold.id, 1_700_000_100);
    await insertBadgeEarning(user.userId, gold.id, 1_700_000_300);
    await insertBadgeEarning(user.userId, silver.id, 1_700_000_200);

    const unfiltered = await app.request(
      authRequest("/api/v1/badge-earnings?order=asc", "GET", user.token),
      undefined,
      env,
    );
    expect(unfiltered.status).toBe(200);
    const unfilteredBody = await unfiltered.json<HistoryResponse>();
    expect(unfilteredBody.total).toBe(3);

    const filtered = await app.request(
      authRequest(
        `/api/v1/badge-earnings?order=asc&badgeId=${gold.id}`,
        "GET",
        user.token,
      ),
      undefined,
      env,
    );
    expect(filtered.status).toBe(200);
    const filteredBody = await filtered.json<HistoryResponse>();
    expect(filteredBody.total).toBe(2);
    expect(filteredBody.badgeEarnings).toHaveLength(2);
    expect(
      filteredBody.badgeEarnings.every((row) => row.badgeId === gold.id),
    ).toBe(true);
    expect(filteredBody.badgeEarnings.map((row) => row.earnedAt)).toEqual([
      iso(1_700_000_100),
      iso(1_700_000_300),
    ]);
  });

  test("summarizes the earnings per badge", async () => {
    const user = await signUp();
    const gold = await createBadge(user.token, "Gold star");
    const silver = await createBadge(user.token, "Silver star");
    const t1 = 1_700_000_100;
    const t2 = 1_700_000_200;
    const t3 = 1_700_000_300;
    await insertBadgeEarning(user.userId, gold.id, t1);
    await insertBadgeEarning(user.userId, silver.id, t2);
    await insertBadgeEarning(user.userId, gold.id, t3);

    const res = await app.request(
      authRequest("/api/v1/badge-earnings/summary?order=asc", "GET", user.token),
      undefined,
      env,
    );
    expect(res.status).toBe(200);
    const body = await res.json<SummaryResponse>();
    expect(body.page).toBe(1);
    expect(body.limit).toBe(10);
    expect(body.total).toBe(2);
    expect(body.badges).toHaveLength(2);
    // Silver star has the oldest last earn at t2, so it comes first
    // in asc.
    expect(body.badges[0]).toEqual({
      id: silver.id,
      title: "Silver star",
      url: silver.url,
      count: 1,
      firstEarnedAt: iso(t2),
      lastEarnedAt: iso(t2),
    });
    expect(body.badges[1]).toEqual({
      id: gold.id,
      title: "Gold star",
      url: gold.url,
      count: 2,
      firstEarnedAt: iso(t1),
      lastEarnedAt: iso(t3),
    });

    const desc = await app.request(
      authRequest("/api/v1/badge-earnings/summary?order=desc", "GET", user.token),
      undefined,
      env,
    );
    expect(desc.status).toBe(200);
    const descBody = await desc.json<SummaryResponse>();
    expect(descBody.badges.map((row) => row.id)).toEqual([gold.id, silver.id]);
  });

  test("breaks the summary order ties with the badgeId", async () => {
    const user = await signUp();
    const gold = await createBadge(user.token, "Gold star");
    const silver = await createBadge(user.token, "Silver star");
    const at = 1_700_000_000;
    await insertBadgeEarning(user.userId, gold.id, at);
    await insertBadgeEarning(user.userId, silver.id, at);
    const [firstId, secondId] = [gold.id, silver.id].sort();

    const asc = await app.request(
      authRequest("/api/v1/badge-earnings/summary?order=asc", "GET", user.token),
      undefined,
      env,
    );
    expect(asc.status).toBe(200);
    const ascBody = await asc.json<SummaryResponse>();
    expect(ascBody.badges.map((row) => row.id)).toEqual([firstId, secondId]);

    const desc = await app.request(
      authRequest("/api/v1/badge-earnings/summary?order=desc", "GET", user.token),
      undefined,
      env,
    );
    expect(desc.status).toBe(200);
    const descBody = await desc.json<SummaryResponse>();
    expect(descBody.badges.map((row) => row.id)).toEqual([secondId, firstId]);
  });

  test("keeps a soft-deleted badge in the summary", async () => {
    const user = await signUp();
    const badge = await createBadge(user.token, "Old badge");
    await insertBadgeEarning(user.userId, badge.id, 1_700_000_100);

    const deleteRes = await app.request(
      authRequest(`/api/v1/badges/${badge.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const res = await app.request(
      authRequest("/api/v1/badge-earnings/summary", "GET", user.token),
      undefined,
      env,
    );
    expect(res.status).toBe(200);
    const body = await res.json<SummaryResponse>();
    expect(body.total).toBe(1);
    expect(body.badges).toHaveLength(1);
    expect(body.badges[0].id).toBe(badge.id);
    expect(body.badges[0].title).toBe("Old badge");
    expect(body.badges[0].count).toBe(1);
  });

  test("shows only the earnings of the authenticated user", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const aliceBadge = await createBadge(alice.token, "Alice badge");
    const bobBadge = await createBadge(bob.token, "Bob badge");
    await insertBadgeEarning(alice.userId, aliceBadge.id, 1_700_000_100);
    await insertBadgeEarning(bob.userId, bobBadge.id, 1_700_000_200);
    await insertBadgeEarning(bob.userId, bobBadge.id, 1_700_000_300);

    const history = await app.request(
      authRequest("/api/v1/badge-earnings?order=asc", "GET", alice.token),
      undefined,
      env,
    );
    expect(history.status).toBe(200);
    const historyBody = await history.json<HistoryResponse>();
    expect(historyBody.total).toBe(1);
    expect(historyBody.badgeEarnings.map((row) => row.badgeId)).toEqual([
      aliceBadge.id,
    ]);

    const summary = await app.request(
      authRequest("/api/v1/badge-earnings/summary", "GET", alice.token),
      undefined,
      env,
    );
    expect(summary.status).toBe(200);
    const summaryBody = await summary.json<SummaryResponse>();
    expect(summaryBody.total).toBe(1);
    expect(summaryBody.badges.map((row) => row.id)).toEqual([aliceBadge.id]);
    expect(summaryBody.badges[0].count).toBe(1);
  });

  test("rejects invalid query values with 400", async () => {
    const user = await signUp();
    const paths = [
      "/api/v1/badge-earnings?page=0",
      "/api/v1/badge-earnings?limit=500",
      "/api/v1/badge-earnings?order=foo",
      "/api/v1/badge-earnings/summary?page=0",
      "/api/v1/badge-earnings/summary?limit=500",
      "/api/v1/badge-earnings/summary?order=foo",
    ];

    for (const path of paths) {
      const res = await app.request(
        authRequest(path, "GET", user.token),
        undefined,
        env,
      );
      expect(res.status, path).toBe(400);
    }
  });

  test("shows the badge-earning paths in the OpenAPI document", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const spec = await res.json<{
      paths: Record<string, Record<string, { tags?: string[] }>>;
    }>();
    expect(Object.keys(spec.paths)).toEqual(
      expect.arrayContaining([
        "/api/v1/badge-earnings",
        "/api/v1/badge-earnings/summary",
      ]),
    );
    expect(Object.keys(spec.paths["/api/v1/badge-earnings"] ?? {})).toEqual([
      "get",
    ]);
    expect(Object.keys(spec.paths["/api/v1/badge-earnings/summary"] ?? {})).toEqual(
      ["get"],
    );
    expect(spec.paths["/api/v1/badge-earnings"]?.get?.tags).toEqual([
      "badge-earnings",
    ]);
  });
});
