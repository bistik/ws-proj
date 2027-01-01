import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

/**
 * Tests for the shared worksheet reward badge setting of issue #213.
 * The setting is one default row in badge_setting.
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

type BadgeSettingRow = {
  id: string;
  worksheetId: string | null;
  completionBadgeId: string;
  silverBadgeId: string;
  goldBadgeId: string;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: number;
  updatedAt: number;
};

type OpenApiSchema = {
  properties?: Record<string, OpenApiSchema>;
  items?: OpenApiSchema;
  anyOf?: OpenApiSchema[];
  oneOf?: OpenApiSchema[];
  allOf?: OpenApiSchema[];
};

type OpenApiDocument = {
  paths: Record<string, Record<string, unknown>>;
  components: {
    schemas: Record<string, OpenApiSchema>;
  };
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
  expect(res.status, "sign-up must succeed").toBe(200);
  const body = await res.json<{ token: string; user: { id: string } }>();
  await env.DB.prepare("UPDATE user SET role = ?, email_verified = 1 WHERE id = ?")
    .bind("admin", body.user.id)
    .run();
  return { token: body.token, userId: body.user.id };
}

// Create one badge for the given user. Return the response body.
async function createBadge(token: string, title: string) {
  const res = await app.request(
    authMultipartRequest(
      "/api/v1/badges",
      "POST",
      token,
      badgeForm(title, pngFile()),
    ),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/badges must create the badge").toBe(201);
  return res.json<Badge>();
}

// Create one worksheet for the given user. Return the row id.
async function createWorksheet(token: string, title: string) {
  const res = await app.request(
    authRequest("/api/v1/worksheets", "POST", token, { title }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/worksheets must create").toBe(201);
  return res.json<{ id: string }>();
}

// Send PUT /api/v1/badge-settings.
function putSettingRequest(token: string, setting: BadgeSetting) {
  return app.request(
    authRequest("/api/v1/badge-settings", "PUT", token, setting),
    undefined,
    env,
  );
}

// Parse a saved setting from a direct or wrapped PUT response body.
function savedSetting(body: BadgeSetting | { badgeSetting: BadgeSetting }) {
  return "badgeSetting" in body ? body.badgeSetting : body;
}

// Read the default badge_setting row.
function readDefaultSettingRow() {
  return env.DB.prepare(
    "SELECT id, worksheet_id as worksheetId, " +
      "completion_badge_id as completionBadgeId, " +
      "silver_badge_id as silverBadgeId, " +
      "gold_badge_id as goldBadgeId, " +
      "created_by as createdBy, updated_by as updatedBy, " +
      "created_at as createdAt, updated_at as updatedAt " +
      "FROM badge_setting WHERE id = 'default'",
  ).first<BadgeSettingRow>();
}

// Insert one badge_setting row directly.
async function insertSettingRow(row: {
  id: string;
  worksheetId: string | null;
  setting: BadgeSetting;
  createdBy: string;
  updatedBy: string;
  timestamp: number;
}) {
  await env.DB.prepare(
    "INSERT INTO badge_setting " +
      "(id, worksheet_id, completion_badge_id, silver_badge_id, " +
      "gold_badge_id, created_by, updated_by, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(
      row.id,
      row.worksheetId,
      row.setting.completionBadgeId,
      row.setting.silverBadgeId,
      row.setting.goldBadgeId,
      row.createdBy,
      row.updatedBy,
      row.timestamp,
      row.timestamp,
    )
    .run();
}

// Assert that one database statement fails.
async function expectDatabaseReject(
  sql: string,
  binds: unknown[],
  label: string,
) {
  let failed = false;
  try {
    await env.DB.prepare(sql).bind(...binds).run();
  } catch {
    failed = true;
  }
  expect(failed, label).toBe(true);
}

// Assert one JSON error response with a clear message.
async function expectJsonError(res: Response, status: number, label: string) {
  expect(res.status, label).toBe(status);
  expect(res.headers.get("content-type"), label).toContain("application/json");
  const body = await res.json<{ error?: unknown }>();
  expect(typeof body.error, label).toBe("string");
  expect(body.error, label).not.toBe("");
  return body.error as string;
}

// Collect every property name in one OpenAPI schema and its children.
function collectSchemaProperties(
  schema: OpenApiSchema | undefined,
  names = new Set<string>(),
): Set<string> {
  if (!schema) {
    return names;
  }
  for (const [key, value] of Object.entries(schema.properties ?? {})) {
    names.add(key);
    collectSchemaProperties(value, names);
  }
  collectSchemaProperties(schema.items, names);
  for (const branch of [
    ...(schema.anyOf ?? []),
    ...(schema.oneOf ?? []),
    ...(schema.allOf ?? []),
  ]) {
    collectSchemaProperties(branch, names);
  }
  return names;
}

describe("badge setting", () => {
  test("rejects unauthenticated badge setting requests with 401", async () => {
    const requests: Array<[string, string, unknown]> = [
      ["GET", "/api/v1/badge-settings", undefined],
      [
        "PUT",
        "/api/v1/badge-settings",
        {
          completionBadgeId: "completion",
          silverBadgeId: "silver",
          goldBadgeId: "gold",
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
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(await res.json()).toEqual({ error: "Unauthorized" });
    }
  });

  test("returns a null setting when no setting exists", async () => {
    const user = await signUp();

    const res = await app.request(
      authRequest("/api/v1/badge-settings", "GET", user.token),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ badgeSetting: null });
  });

  test("creates the default setting and returns it from GET", async () => {
    const user = await signUp();
    const completion = await createBadge(user.token, "Completion");
    const silver = await createBadge(user.token, "Silver");
    const gold = await createBadge(user.token, "Gold");
    const setting: BadgeSetting = {
      completionBadgeId: completion.id,
      silverBadgeId: silver.id,
      goldBadgeId: gold.id,
    };

    const putRes = await putSettingRequest(user.token, setting);
    expect(putRes.status).toBe(200);
    expect(savedSetting(await putRes.json())).toEqual(setting);

    const getRes = await app.request(
      authRequest("/api/v1/badge-settings", "GET", user.token),
      undefined,
      env,
    );
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({ badgeSetting: setting });

    const row = await readDefaultSettingRow();
    expect(row).not.toBeNull();
    expect(row?.id).toBe("default");
    expect(row?.worksheetId).toBeNull();
    expect(row?.completionBadgeId).toBe(completion.id);
    expect(row?.silverBadgeId).toBe(silver.id);
    expect(row?.goldBadgeId).toBe(gold.id);
    expect(row?.createdBy).toBe(user.userId);
    expect(row?.createdAt).toBeGreaterThan(0);
  });

  test("replaces the setting and keeps its creation fields", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const first = await createBadge(alice.token, "First");
    const second = await createBadge(alice.token, "Second");
    const third = await createBadge(alice.token, "Third");
    const fourth = await createBadge(alice.token, "Fourth");
    const initial: BadgeSetting = {
      completionBadgeId: first.id,
      silverBadgeId: second.id,
      goldBadgeId: third.id,
    };
    const replacement: BadgeSetting = {
      completionBadgeId: second.id,
      silverBadgeId: third.id,
      goldBadgeId: fourth.id,
    };

    const firstRes = await putSettingRequest(alice.token, initial);
    expect(firstRes.status).toBe(200);
    await env.DB.prepare(
      "UPDATE badge_setting SET created_at = ?, updated_at = ? " +
        "WHERE id = 'default'",
    )
      .bind(1_700_000_000, 1_700_000_000)
      .run();

    const secondRes = await putSettingRequest(bob.token, replacement);
    expect(secondRes.status).toBe(200);
    expect(savedSetting(await secondRes.json())).toEqual(replacement);

    const getRes = await app.request(
      authRequest("/api/v1/badge-settings", "GET", alice.token),
      undefined,
      env,
    );
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({ badgeSetting: replacement });

    const row = await readDefaultSettingRow();
    expect(row?.completionBadgeId).toBe(replacement.completionBadgeId);
    expect(row?.silverBadgeId).toBe(replacement.silverBadgeId);
    expect(row?.goldBadgeId).toBe(replacement.goldBadgeId);
    expect(row?.createdBy).toBe(alice.userId);
    expect(row?.createdAt).toBe(1_700_000_000);
    expect(row?.updatedBy).toBe(bob.userId);
    expect(row?.updatedAt).toBeGreaterThan(1_700_000_000);
  });

  test("shares badges and the setting between admins", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const completion = await createBadge(alice.token, "Shared completion");
    const silver = await createBadge(alice.token, "Shared silver");
    const gold = await createBadge(alice.token, "Shared gold");
    const setting: BadgeSetting = {
      completionBadgeId: completion.id,
      silverBadgeId: silver.id,
      goldBadgeId: gold.id,
    };

    const listRes = await app.request(
      authRequest("/api/v1/badges?order=asc", "GET", bob.token),
      undefined,
      env,
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json<{ badges: Badge[] }>();
    expect(listBody.badges.map((badge) => badge.id)).toEqual(
      expect.arrayContaining([completion.id, silver.id, gold.id]),
    );
    expect(
      listBody.badges
        .filter((badge) => badge.id === completion.id)
        .map((badge) => badge.createdBy),
    ).toEqual([alice.userId]);

    const getBadgeRes = await app.request(
      authRequest(`/api/v1/badges/${completion.id}`, "GET", bob.token),
      undefined,
      env,
    );
    expect(getBadgeRes.status).toBe(200);
    const shared = await getBadgeRes.json<Badge>();
    expect(shared.createdBy).toBe(alice.userId);

    const putRes = await putSettingRequest(bob.token, setting);
    expect(putRes.status).toBe(200);

    const getSettingRes = await app.request(
      authRequest("/api/v1/badge-settings", "GET", alice.token),
      undefined,
      env,
    );
    expect(getSettingRes.status).toBe(200);
    expect(await getSettingRes.json()).toEqual({ badgeSetting: setting });
  });

  test("rejects invalid badge setting requests with 400", async () => {
    const user = await signUp();
    const completion = await createBadge(user.token, "Completion");
    const silver = await createBadge(user.token, "Silver");
    const gold = await createBadge(user.token, "Gold");
    const deleted = await createBadge(user.token, "Deleted");
    const deleteRes = await app.request(
      authRequest(`/api/v1/badges/${deleted.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const cases: Array<[string, unknown]> = [
      [
        "missing role",
        {
          completionBadgeId: completion.id,
          silverBadgeId: silver.id,
        },
      ],
      [
        "unknown badge",
        {
          completionBadgeId: crypto.randomUUID(),
          silverBadgeId: silver.id,
          goldBadgeId: gold.id,
        },
      ],
      [
        "soft-deleted badge",
        {
          completionBadgeId: deleted.id,
          silverBadgeId: silver.id,
          goldBadgeId: gold.id,
        },
      ],
      [
        "repeated badge",
        {
          completionBadgeId: completion.id,
          silverBadgeId: completion.id,
          goldBadgeId: gold.id,
        },
      ],
    ];

    for (const [label, body] of cases) {
      const res = await app.request(
        authRequest("/api/v1/badge-settings", "PUT", user.token, body),
        undefined,
        env,
      );
      await expectJsonError(res, 400, label);
    }

    const getRes = await app.request(
      authRequest("/api/v1/badge-settings", "GET", user.token),
      undefined,
      env,
    );
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({ badgeSetting: null });
  });

  test("rejects deleting every badge role used by the setting with 409", async () => {
    const user = await signUp();
    const completion = await createBadge(user.token, "Completion");
    const silver = await createBadge(user.token, "Silver");
    const gold = await createBadge(user.token, "Gold");
    const setting: BadgeSetting = {
      completionBadgeId: completion.id,
      silverBadgeId: silver.id,
      goldBadgeId: gold.id,
    };
    const putRes = await putSettingRequest(user.token, setting);
    expect(putRes.status).toBe(200);

    for (const [role, badge] of [
      ["completion", completion],
      ["silver", silver],
      ["gold", gold],
    ] as const) {
      const res = await app.request(
        authRequest(`/api/v1/badges/${badge.id}`, "DELETE", user.token),
        undefined,
        env,
      );
      const message = await expectJsonError(res, 409, role);
      expect(message).toMatch(/used|in use|setting|badge/i);
    }

    const getRes = await app.request(
      authRequest(`/api/v1/badges/${completion.id}`, "GET", user.token),
      undefined,
      env,
    );
    expect(getRes.status).toBe(200);
  });

  test("allows deleting a badge after the setting replaces it", async () => {
    const user = await signUp();
    const oldBadge = await createBadge(user.token, "Old");
    const silver = await createBadge(user.token, "Silver");
    const gold = await createBadge(user.token, "Gold");
    const replacement = await createBadge(user.token, "Replacement");

    const firstRes = await putSettingRequest(user.token, {
      completionBadgeId: oldBadge.id,
      silverBadgeId: silver.id,
      goldBadgeId: gold.id,
    });
    expect(firstRes.status).toBe(200);
    const secondRes = await putSettingRequest(user.token, {
      completionBadgeId: replacement.id,
      silverBadgeId: silver.id,
      goldBadgeId: gold.id,
    });
    expect(secondRes.status).toBe(200);

    const deleteRes = await app.request(
      authRequest(`/api/v1/badges/${oldBadge.id}`, "DELETE", user.token),
      undefined,
      env,
    );
    expect(deleteRes.status).toBe(204);

    const getRes = await app.request(
      authRequest(`/api/v1/badges/${oldBadge.id}`, "GET", user.token),
      undefined,
      env,
    );
    expect(getRes.status).toBe(404);
  });

  test("rejects deleting a badge used by a worksheet override with 409", async () => {
    const user = await signUp();
    const completion = await createBadge(user.token, "Completion");
    const silver = await createBadge(user.token, "Silver");
    const gold = await createBadge(user.token, "Gold");
    const worksheet = await createWorksheet(user.token, "Override worksheet");

    await insertSettingRow({
      id: crypto.randomUUID(),
      worksheetId: worksheet.id,
      setting: {
        completionBadgeId: completion.id,
        silverBadgeId: silver.id,
        goldBadgeId: gold.id,
      },
      createdBy: user.userId,
      updatedBy: user.userId,
      timestamp: 1_700_000_000,
    });

    const deleteRes = await app.request(
      authRequest(
        `/api/v1/badges/${completion.id}`,
        "DELETE",
        user.token,
      ),
      undefined,
      env,
    );

    await expectJsonError(deleteRes, 409, "override badge delete");
  });

  test("allows editing a badge used by the setting", async () => {
    const user = await signUp();
    const completion = await createBadge(user.token, "Completion");
    const silver = await createBadge(user.token, "Silver");
    const gold = await createBadge(user.token, "Gold");
    const putRes = await putSettingRequest(user.token, {
      completionBadgeId: completion.id,
      silverBadgeId: silver.id,
      goldBadgeId: gold.id,
    });
    expect(putRes.status).toBe(200);

    const form = new FormData();
    form.set("title", "Edited completion");
    const patchRes = await app.request(
      authMultipartRequest(
        `/api/v1/badges/${completion.id}`,
        "PATCH",
        user.token,
        form,
      ),
      undefined,
      env,
    );

    expect(patchRes.status).toBe(200);
    const body = await patchRes.json<Badge>();
    expect(body.title).toBe("Edited completion");
    expect(body.createdBy).toBe(user.userId);
  });

  test("enforces badge setting constraints in the database", async () => {
    const user = await signUp();
    const completion = await createBadge(user.token, "Completion");
    const silver = await createBadge(user.token, "Silver");
    const gold = await createBadge(user.token, "Gold");
    const worksheet = await createWorksheet(user.token, "Constraint worksheet");
    const setting: BadgeSetting = {
      completionBadgeId: completion.id,
      silverBadgeId: silver.id,
      goldBadgeId: gold.id,
    };
    const insertSql =
      "INSERT INTO badge_setting " +
      "(id, worksheet_id, completion_badge_id, silver_badge_id, " +
      "gold_badge_id, created_by, updated_by, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)";
    const timestamp = 1_700_000_000;

    await insertSettingRow({
      id: "default",
      worksheetId: null,
      setting,
      createdBy: user.userId,
      updatedBy: user.userId,
      timestamp,
    });

    await expectDatabaseReject(
      insertSql,
      [
        "default",
        null,
        completion.id,
        silver.id,
        gold.id,
        user.userId,
        user.userId,
        timestamp,
        timestamp,
      ],
      "second global row",
    );
    await expectDatabaseReject(
      insertSql,
      [
        crypto.randomUUID(),
        null,
        completion.id,
        silver.id,
        gold.id,
        user.userId,
        user.userId,
        timestamp,
        timestamp,
      ],
      "id and worksheet_id mismatch",
    );
    await expectDatabaseReject(
      insertSql,
      [
        crypto.randomUUID(),
        worksheet.id,
        completion.id,
        completion.id,
        gold.id,
        user.userId,
        user.userId,
        timestamp,
        timestamp,
      ],
      "repeated badge ids",
    );

    await insertSettingRow({
      id: crypto.randomUUID(),
      worksheetId: worksheet.id,
      setting,
      createdBy: user.userId,
      updatedBy: user.userId,
      timestamp,
    });
    await expectDatabaseReject(
      insertSql,
      [
        crypto.randomUUID(),
        worksheet.id,
        silver.id,
        gold.id,
        completion.id,
        user.userId,
        user.userId,
        timestamp,
        timestamp,
      ],
      "second override for one worksheet",
    );
  });

  test("renames the badge owner column and keeps its data", async () => {
    const columns = await env.DB.prepare("PRAGMA table_info(badge)").all<{
      name: string;
    }>();
    const names = columns.results.map((row) => row.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "id",
        "title",
        "url",
        "created_by",
        "created_at",
        "updated_at",
        "deleted_at",
      ]),
    );
    expect(names).not.toContain("user_id");

    const indexList = await env.DB.prepare("PRAGMA index_list(badge)").all<{
      name: string;
    }>();
    const indexColumns: string[][] = [];
    for (const index of indexList.results) {
      const info = await env.DB.prepare(
        `PRAGMA index_info("${index.name.replaceAll('"', '""')}")`,
      ).all<{ name: string }>();
      indexColumns.push(info.results.map((row) => row.name));
    }
    expect(indexColumns).toContainEqual(["created_at"]);
    expect(indexColumns).not.toContainEqual(["user_id", "created_at"]);
    expect(indexColumns).not.toContainEqual(["created_by", "created_at"]);

    const user = await signUp();
    const badge = await createBadge(user.token, "Migrated badge");
    const row = await env.DB.prepare(
      "SELECT created_by as createdBy, created_at as createdAt " +
        "FROM badge WHERE id = ?",
    )
      .bind(badge.id)
      .first<{ createdBy: string; createdAt: number }>();
    expect(row?.createdBy).toBe(user.userId);
    expect(new Date((row?.createdAt ?? 0) * 1000).toISOString()).toBe(
      badge.createdAt,
    );
  });

  test("documents badge settings and createdBy in OpenAPI", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);
    const spec = await res.json<OpenApiDocument>();

    const path = spec.paths["/api/v1/badge-settings"];
    expect(path, "the badge-settings path must exist").toBeDefined();
    expect(Object.keys(path ?? {})).toEqual(["get", "put"]);

    const badgeSchema = spec.components.schemas.Badge;
    expect(badgeSchema?.properties).toHaveProperty("createdBy");
    expect(badgeSchema?.properties).not.toHaveProperty("userId");

    const settingSchema = Object.values(spec.components.schemas).find(
      (schema) => {
        const names = collectSchemaProperties(schema);
        return (
          names.has("completionBadgeId") &&
          names.has("silverBadgeId") &&
          names.has("goldBadgeId")
        );
      },
    );
    expect(settingSchema, "a badge setting schema must exist").toBeDefined();

    expect(JSON.stringify(spec)).toContain(
      "NULL `worksheet_id` is the global setting. A value is a worksheet override.",
    );
  });
});
