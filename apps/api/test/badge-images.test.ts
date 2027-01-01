import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";
const PUBLIC_BADGE_PREFIX = `${env.PUBLIC_BADGE_IMAGE_BASE_URL}/badge/`;
const CACHE_CONTROL = "public, max-age=31536000, immutable";

type Badge = {
  id: string;
  title: string;
  url: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
};

const PNG_A_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const PNG_B_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function pngBytes(base64 = PNG_A_BASE64) {
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

function pngFile(bytes: Uint8Array) {
  return new File([bytes], "badge.png", { type: "image/png" });
}

function badgeKeyFromUrl(url: string) {
  const prefix = `${env.PUBLIC_BADGE_IMAGE_BASE_URL}/`;
  return url.slice(prefix.length);
}

function badgeForm(title: string, image?: File) {
  const form = new FormData();
  form.set("title", title);
  if (image) {
    form.set("image", image);
  }
  return form;
}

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

function multipartRequest(
  path: string,
  method: string,
  form: FormData,
  token?: string,
) {
  const headers: Record<string, string> = { Origin: ORIGIN };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return new Request(`${BASE_URL}${path}`, {
    method,
    headers,
    body: form,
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
    .bind("admin", body.user.id)
    .run();
  return { token: body.token, userId: body.user.id };
}

async function createBadge(
  token: string,
  title: string,
  bytes = pngBytes(),
) {
  const res = await app.request(
    multipartRequest(
      "/api/v1/badges",
      "POST",
      badgeForm(title, pngFile(bytes)),
      token,
    ),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/badges must create the badge").toBe(201);
  return res.json<Badge>();
}

async function expectJsonError(res: Response, status: number, label: string) {
  expect(res.status, label).toBe(status);
  expect(res.headers.get("content-type"), label).toContain("application/json");
  const body = await res.json<{ error?: unknown }>();
  expect(typeof body.error, label).toBe("string");
  expect(body.error, label).not.toBe("");
}

describe("badge images", () => {
  test("rejects an unauthenticated multipart create with 401 JSON", async () => {
    const res = await app.request(
      multipartRequest(
        "/api/v1/badges",
        "POST",
        badgeForm("No auth", pngFile(pngBytes())),
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  test("creates a badge and stores the PNG in R2", async () => {
    const user = await signUp();
    const bytes = pngBytes();

    const res = await app.request(
      multipartRequest(
        "/api/v1/badges",
        "POST",
        badgeForm("Gold star", pngFile(bytes)),
        user.token,
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(201);
    const badge = await res.json<Badge>();
    expect(badge.title).toBe("Gold star");
    expect(badge.url.startsWith(PUBLIC_BADGE_PREFIX)).toBe(true);
    expect(badge.url).toBe(`${PUBLIC_BADGE_PREFIX}${badge.id}.png`);

    const object = await env.STATIC_BUCKET.get(`badge/${badge.id}.png`);
    expect(object).not.toBeNull();
    if (!object) {
      throw new Error("Expected the badge PNG in R2");
    }
    expect(object.httpMetadata?.contentType).toBe("image/png");
    expect(object.httpMetadata?.cacheControl).toBe(CACHE_CONTROL);
    const stored = new Uint8Array(await object.arrayBuffer());
    expect(Array.from(stored)).toEqual(Array.from(bytes));
  });

  test("serves the uploaded image from the configured public URL", async () => {
    const user = await signUp();
    const badge = await createBadge(user.token, "Served badge");

    const res = await app.request(badge.url, undefined, env);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe(CACHE_CONTROL);
    const stored = new Uint8Array(await res.arrayBuffer());
    expect(Array.from(stored)).toEqual(Array.from(pngBytes()));
  });

  test("returns 404 for a missing image on the local static route", async () => {
    const res = await app.request(
      `${BASE_URL}/api/dev/static/badge/missing.png`,
      undefined,
      env,
    );

    expect(res.status).toBe(404);
  });

  test("disables the local static route in production", async () => {
    const user = await signUp();
    const badge = await createBadge(user.token, "Production badge");
    const productionEnv = { ...env, ENVIRONMENT: "production" };

    const res = await app.request(badge.url, undefined, productionEnv);

    expect(res.status).toBe(404);
  });

  test("rejects a create with a wrong or disguised file type", async () => {
    const user = await signUp();
    const encoder = new TextEncoder();
    const cases: Array<[string, File]> = [
      [
        "plain text",
        new File([encoder.encode("not an image")], "badge.txt", {
          type: "text/plain",
        }),
      ],
      [
        "renamed text with PNG header",
        new File([encoder.encode("not an image")], "badge.png", {
          type: "image/png",
        }),
      ],
      [
        "SVG",
        new File(
          [encoder.encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')],
          "badge.svg",
          { type: "image/svg+xml" },
        ),
      ],
    ];

    for (const [label, file] of cases) {
      const res = await app.request(
        multipartRequest(
          "/api/v1/badges",
          "POST",
          badgeForm("Wrong type", file),
          user.token,
        ),
        undefined,
        env,
      );
      await expectJsonError(res, 400, label);
    }
  });

  test("rejects a create with a file over 2 MB", async () => {
    const user = await signUp();
    const bytes = new Uint8Array(2 * 1024 * 1024 + 1);
    bytes.set(pngBytes().slice(0, 8));

    const res = await app.request(
      multipartRequest(
        "/api/v1/badges",
        "POST",
        badgeForm("Too large", pngFile(bytes)),
        user.token,
      ),
      undefined,
      env,
    );

    await expectJsonError(res, 400, "over 2 MB");
  });

  test("rejects a create without an image", async () => {
    const user = await signUp();

    const res = await app.request(
      multipartRequest(
        "/api/v1/badges",
        "POST",
        badgeForm("No image"),
        user.token,
      ),
      undefined,
      env,
    );

    await expectJsonError(res, 400, "missing image");
  });

  test("replaces the image on patch and deletes the old R2 object", async () => {
    const user = await signUp();
    const oldBadge = await createBadge(user.token, "Old title", pngBytes());
    const oldKey = badgeKeyFromUrl(oldBadge.url);
    const newBytes = pngBytes(PNG_B_BASE64);

    const form = new FormData();
    form.set("image", pngFile(newBytes));
    const res = await app.request(
      multipartRequest(
        `/api/v1/badges/${oldBadge.id}`,
        "PATCH",
        form,
        user.token,
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const badge = await res.json<Badge>();
    expect(badge.title).toBe("Old title");
    expect(badge.url).not.toBe(oldBadge.url);
    expect(badge.url.startsWith(PUBLIC_BADGE_PREFIX)).toBe(true);

    const oldObject = await env.STATIC_BUCKET.get(oldKey);
    expect(oldObject).toBeNull();

    const newKey = badgeKeyFromUrl(badge.url);
    const newObject = await env.STATIC_BUCKET.get(newKey);
    expect(newObject).not.toBeNull();
    if (!newObject) {
      throw new Error("Expected the new badge PNG in R2");
    }
    expect(newObject.httpMetadata?.contentType).toBe("image/png");
    const stored = new Uint8Array(await newObject.arrayBuffer());
    expect(Array.from(stored)).toEqual(Array.from(newBytes));
  });

  test("does not delete an unrelated object from a legacy badge URL", async () => {
    const user = await signUp();
    const badge = await createBadge(user.token, "Legacy badge");
    const legacyKey = "badge/icb_cone.png";
    await env.STATIC_BUCKET.put(legacyKey, pngBytes());
    await env.DB.prepare("UPDATE badge SET url = ? WHERE id = ?")
      .bind(`${PUBLIC_BADGE_PREFIX}icb_cone.png`, badge.id)
      .run();

    const form = new FormData();
    form.set("image", pngFile(pngBytes(PNG_B_BASE64)));
    const res = await app.request(
      multipartRequest(
        `/api/v1/badges/${badge.id}`,
        "PATCH",
        form,
        user.token,
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    expect(await env.STATIC_BUCKET.get(legacyKey)).not.toBeNull();
  });

  test("rejects a patch with no field", async () => {
    const user = await signUp();
    const badge = await createBadge(user.token, "My badge");
    const form = new FormData();

    const res = await app.request(
      multipartRequest(
        `/api/v1/badges/${badge.id}`,
        "PATCH",
        form,
        user.token,
      ),
      undefined,
      env,
    );

    await expectJsonError(res, 400, "empty patch");
  });

  test("documents multipart bodies for create and patch", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    const spec = await res.json<{
      paths: Record<
        string,
        Record<
          string,
          { requestBody?: { content?: Record<string, unknown> } }
        >
      >;
    }>();

    const createContent =
      spec.paths["/api/v1/badges"]?.post?.requestBody?.content ?? {};
    const patchContent =
      spec.paths["/api/v1/badges/{id}"]?.patch?.requestBody?.content ?? {};

    expect(createContent).toHaveProperty("multipart/form-data");
    expect(patchContent).toHaveProperty("multipart/form-data");
  });
});
