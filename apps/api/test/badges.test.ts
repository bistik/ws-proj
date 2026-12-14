import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

// Shape of a badge in the API responses.
type Badge = {
  id: string;
  title: string;
  url: string;
  userId: string;
  createdAt: string;
  updatedAt: string;
};

// Shape of the list response.
type ListResponse = {
  badges: Badge[];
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
  return { token: body.token, userId: body.user.id };
}

// Create one badge for the given user. Return the response body.
async function createBadge(
  token: string,
  title: string,
  url = "https://example.com/badge.png",
) {
  const res = await app.request(
    authRequest("/api/v1/badges", "POST", token, { title, url }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/badges must create the badge").toBe(201);
  return res.json<Badge>();
}

describe("badges", () => {
  test("rejects unauthenticated requests with 401", async () => {
    const requests: Array<[string, string, unknown]> = [
      ["GET", "/api/v1/badges", undefined],
      ["GET", "/api/v1/badges/some-id", undefined],
      ["POST", "/api/v1/badges", { title: "No auth", url: "https://example.com/b.png" }],
      ["PATCH", "/api/v1/badges/some-id", { title: "No auth" }],
      ["DELETE", "/api/v1/badges/some-id", undefined],
    ];

    for (const [method, path, body] of requests) {
      const res = await app.request(jsonRequest(path, method, body), undefined, env);
      expect(res.status, `${method} ${path}`).toBe(401);
      // Every error body is JSON, so a client can always parse it.
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(await res.json()).toEqual({ error: "Unauthorized" });
    }
  });

  test("creates a badge with a title and a url", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest("/api/v1/badges", "POST", user.token, {
        title: "Gold star",
        url: "https://example.com/gold-star.png",
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<Badge>();
    expect(body.id).toBeTruthy();
    expect(body.title).toBe("Gold star");
    expect(body.url).toBe("https://example.com/gold-star.png");
    expect(body.userId).toBe(user.userId);
    // deleted_at is an internal column. The API must not expose it.
    expect(body).not.toHaveProperty("deletedAt");
  });

  test("accepts a create request with a title of 200 characters", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest("/api/v1/badges", "POST", user.token, {
        title: "x".repeat(200),
        url: "https://example.com/badge.png",
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<Badge>();
    expect(body.title).toHaveLength(200);
  });

  test("rejects a create request with a title of 201 characters", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest("/api/v1/badges", "POST", user.token, {
        title: "x".repeat(201),
        url: "https://example.com/badge.png",
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(400);
  });

  test("rejects a create request with an invalid title", async () => {
    const user = await signUp();

    const cases: unknown[] = [
      { title: "", url: "https://example.com/badge.png" },
      { title: "   ", url: "https://example.com/badge.png" },
      { url: "https://example.com/badge.png" },
    ];

    for (const body of cases) {
      const res = await app.request(
        authRequest("/api/v1/badges", "POST", user.token, body),
        undefined,
        env,
      );
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  test("rejects a create request with a url without http or https", async () => {
    const user = await signUp();

    const cases: unknown[] = [
      { title: "My badge", url: "ftp://example.com/badge.png" },
      { title: "My badge", url: "example.com/badge.png" },
      { title: "My badge", url: "" },
      { title: "My badge" },
    ];

    for (const body of cases) {
      const res = await app.request(
        authRequest("/api/v1/badges", "POST", user.token, body),
        undefined,
        env,
      );
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  test("trims the title and the url on create", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest("/api/v1/badges", "POST", user.token, {
        title: "  Gold star  ",
        url: "  https://example.com/gold-star.png  ",
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const body = await res.json<Badge>();
    expect(body.title).toBe("Gold star");
    expect(body.url).toBe("https://example.com/gold-star.png");
  });

  test("lists only the badges of the user in the requested order", async () => {
    const alice = await signUp();
    const bob = await signUp();
    await createBadge(alice.token, "First");
    await createBadge(alice.token, "Second");
    await createBadge(bob.token, "Bob badge");

    const asc = await app.request(
      authRequest("/api/v1/badges?order=asc", "GET", alice.token),
      undefined,
      env,
    );
    expect(asc.status).toBe(200);
    const ascBody = await asc.json<ListResponse>();
    expect(ascBody.badges.map((badge) => badge.title)).toEqual(["First", "Second"]);
    expect(
      ascBody.badges.every((badge) => badge.userId === alice.userId),
    ).toBe(true);

    const desc = await app.request(
      authRequest("/api/v1/badges?order=desc", "GET", alice.token),
      undefined,
      env,
    );
    expect(desc.status).toBe(200);
    const descBody = await desc.json<ListResponse>();
    expect(descBody.badges.map((badge) => badge.title)).toEqual(["Second", "First"]);
  });

  test("paginates the list with a default limit of 10", async () => {
    const user = await signUp();
    for (let i = 1; i <= 12; i++) {
      await createBadge(user.token, `Badge ${i}`);
    }

    const first = await app.request(
      authRequest("/api/v1/badges", "GET", user.token),
      undefined,
      env,
    );
    expect(first.status).toBe(200);
    const firstBody = await first.json<ListResponse>();
    expect(firstBody.badges).toHaveLength(10);
    expect(firstBody.page).toBe(1);
    expect(firstBody.limit).toBe(10);
    expect(firstBody.total).toBe(12);

    const second = await app.request(
      authRequest("/api/v1/badges?page=2", "GET", user.token),
      undefined,
      env,
    );
    expect(second.status).toBe(200);
    const secondBody = await second.json<ListResponse>();
    expect(secondBody.badges).toHaveLength(2);
    expect(secondBody.page).toBe(2);
    expect(secondBody.total).toBe(12);
  });

  test("rejects an invalid query value with 400", async () => {
    const user = await signUp();
    await createBadge(user.token, "My badge");

    const cases = [
      "/api/v1/badges?page=abc",
      "/api/v1/badges?page=0",
      "/api/v1/badges?limit=500",
      "/api/v1/badges?order=foo",
    ];

    for (const path of cases) {
      const res = await app.request(authRequest(path, "GET", user.token), undefined, env);
      expect(res.status, path).toBe(400);
    }
  });

  test("returns an owned badge by id", async () => {
    const user = await signUp();
    const badge = await createBadge(user.token, "Gold star");

    const res = await app.request(
      authRequest(`/api/v1/badges/${badge.id}`, "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Badge>();
    expect(body.id).toBe(badge.id);
    expect(body.title).toBe("Gold star");
    expect(body.url).toBe("https://example.com/badge.png");
    expect(body.userId).toBe(user.userId);
  });

  test("hides a badge of a different user with 404", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const badge = await createBadge(alice.token, "Alice badge");

    const res = await app.request(
      authRequest(`/api/v1/badges/${badge.id}`, "GET", bob.token),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/json");
  });

  test("updates the title and the url of an owned badge", async () => {
    const user = await signUp();
    const badge = await createBadge(user.token, "Old title");

    const res = await app.request(
      authRequest(`/api/v1/badges/${badge.id}`, "PATCH", user.token, {
        title: "New title",
        url: "https://example.com/new.png",
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json<Badge>();
    expect(body.id).toBe(badge.id);
    expect(body.title).toBe("New title");
    expect(body.url).toBe("https://example.com/new.png");
  });

  test("keeps an absent field unchanged on patch", async () => {
    const user = await signUp();
    const badge = await createBadge(user.token, "My badge");

    const titleOnly = await app.request(
      authRequest(`/api/v1/badges/${badge.id}`, "PATCH", user.token, {
        title: "New title",
      }),
      undefined,
      env,
    );
    expect(titleOnly.status).toBe(200);
    const titleBody = await titleOnly.json<Badge>();
    // The patch sends no url, so the url stays unchanged.
    expect(titleBody.title).toBe("New title");
    expect(titleBody.url).toBe("https://example.com/badge.png");

    const urlOnly = await app.request(
      authRequest(`/api/v1/badges/${badge.id}`, "PATCH", user.token, {
        url: "https://example.com/other.png",
      }),
      undefined,
      env,
    );
    expect(urlOnly.status).toBe(200);
    const urlBody = await urlOnly.json<Badge>();
    // The patch sends no title, so the title stays unchanged.
    expect(urlBody.title).toBe("New title");
    expect(urlBody.url).toBe("https://example.com/other.png");
  });

  test("rejects a patch with no field or with an empty title", async () => {
    const user = await signUp();
    const badge = await createBadge(user.token, "My badge");

    const cases: unknown[] = [
      {},
      { title: "" },
      { title: "New title", url: "ftp://example.com/badge.png" },
    ];

    for (const body of cases) {
      const res = await app.request(
        authRequest(`/api/v1/badges/${badge.id}`, "PATCH", user.token, body),
        undefined,
        env,
      );
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });

  test("hides a patch of a badge of a different user with 404", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const badge = await createBadge(alice.token, "Alice badge");

    const res = await app.request(
      authRequest(`/api/v1/badges/${badge.id}`, "PATCH", bob.token, {
        title: "Bob title",
      }),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
  });

  test("deletes an owned badge and the list no longer shows it", async () => {
    const user = await signUp();
    const keep = await createBadge(user.token, "Keep");
    const remove = await createBadge(user.token, "Remove");

    const res = await app.request(
      authRequest(`/api/v1/badges/${remove.id}`, "DELETE", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(204);

    const list = await app.request(
      authRequest("/api/v1/badges", "GET", user.token),
      undefined,
      env,
    );
    expect(list.status).toBe(200);
    const listBody = await list.json<ListResponse>();
    expect(listBody.badges).toHaveLength(1);
    expect(listBody.badges[0].id).toBe(keep.id);
    expect(listBody.total).toBe(1);
  });

  test("answers 404 on a second delete of the same badge", async () => {
    const user = await signUp();
    const badge = await createBadge(user.token, "To delete");

    const first = await app.request(
      authRequest(`/api/v1/badges/${badge.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(first.status).toBe(204);

    const second = await app.request(
      authRequest(`/api/v1/badges/${badge.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(second.status).toBe(404);
  });

  test("hides a soft-deleted badge from the view", async () => {
    const user = await signUp();
    const badge = await createBadge(user.token, "To delete");

    const deleteRes = await app.request(
      authRequest(`/api/v1/badges/${badge.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const res = await app.request(
      authRequest(`/api/v1/badges/${badge.id}`, "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
  });

  test("hides a delete of a badge of a different user with 404", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const badge = await createBadge(alice.token, "Alice badge");

    const res = await app.request(
      authRequest(`/api/v1/badges/${badge.id}`, "DELETE", bob.token),
      undefined,
      env,
    );

    expect(res.status).toBe(404);
  });

  test("shows the badge paths in the OpenAPI document", async () => {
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
      expect.arrayContaining(["/api/v1/badges", "/api/v1/badges/{id}"]),
    );
    expect(Object.keys(spec.paths["/api/v1/badges"] ?? {})).toEqual(["get", "post"]);
    expect(Object.keys(spec.paths["/api/v1/badges/{id}"] ?? {})).toEqual([
      "get",
      "patch",
      "delete",
    ]);
    expect(spec.paths["/api/v1/badges"]?.get?.tags).toEqual(["badges"]);
  });
});
