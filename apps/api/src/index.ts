import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { type Context, Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { createAuth } from "./auth";
import type { Bindings } from "./bindings";
import { worksheet } from "./db/schema";
import { openApiDocument } from "./openapi";

type WorksheetsVariables = {
  // Id of the authenticated user. Set by the middleware below.
  userId: string;
};

const app = new Hono<{ Bindings: Bindings }>();

// Global error handler
app.onError((err, c) => {
  // Always log the error to the console
  console.error(`[Error] ${c.req.method} ${c.req.url}:`, err);

  // Handle expected HTTPExceptions cleanly
  if (err instanceof HTTPException) {
    return err.getResponse();
  }

  // Return a generic 500 response for unexpected errors
  return c.json({ error: "Internal Server Error" }, 500);
});

// Build the Better Auth instance for a request. Use the configured URL.
// If it is absent, use the request origin.
function buildAuth(env: Bindings, url: string) {
  const baseURL = env.BETTER_AUTH_URL ?? new URL(url).origin;
  return createAuth(env, baseURL);
}

// Better Auth handler. It serves all endpoints under /api/auth.
app.on(["POST", "GET"], "/api/auth/**", (c) => {
  const auth = buildAuth(c.env, c.req.url);
  return auth.handler(c.req.raw);
});

// Test endpoint only. Remove later.
app.get("/", (c) => c.json({ message: "Hello world" }));

// OpenAPI spec for the worksheets API.
app.get("/api/openapi.json", (c) => c.json(openApiDocument));

// Interactive docs page. Enabled outside production only, like the Better
// Auth openAPI plugin. Scalar reads the spec from /api/openapi.json.
app.get("/api/docs", (c) => {
  if (c.env.ENVIRONMENT === "production") {
    throw new HTTPException(404, { message: "Not Found" });
  }
  return c.html(
    `<!doctype html>
<html>
  <head>
    <title>Worksheets API docs</title>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
  </head>
  <body>
    <script id="api-reference" data-url="/api/openapi.json"></script>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/js"></script>
  </body>
</html>`,
  );
});

// Worksheet routes. Every route requires an authenticated user.
const worksheets = new Hono<{
  Bindings: Bindings;
  Variables: WorksheetsVariables;
}>();

// Reject a request without a session. Otherwise store the user id.
worksheets.use("*", async (c, next) => {
  const auth = buildAuth(c.env, c.req.url);
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session) {
    throw new HTTPException(401, { message: "Unauthorized" });
  }
  c.set("userId", session.user.id);
  await next();
});

// Read the title field from a JSON body. Return null when the body is not
// usable or the title is not a non-empty string.
async function readTitle(c: Context): Promise<string | null> {
  const body = await c.req.json().catch(() => null);
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const title = (body as { title?: unknown }).title;
  if (typeof title !== "string" || title.trim() === "") {
    return null;
  }
  return title;
}

type WorksheetRow = typeof worksheet.$inferSelect;

// Convert a worksheet row to JSON. Do not expose deleted_at. It is an
// internal column for the soft delete.
function toWorksheetJson(row: WorksheetRow) {
  return {
    id: row.id,
    title: row.title,
    userId: row.userId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

// Create a worksheet. The authenticated user becomes the owner.
worksheets.post("/", async (c) => {
  const title = await readTitle(c);
  if (title === null) {
    return c.json({ error: "title is required and must not be empty" }, 400);
  }

  const db = drizzle(c.env.DB);
  const [row] = await db
    .insert(worksheet)
    .values({ id: crypto.randomUUID(), title, userId: c.get("userId") })
    .returning();

  return c.json(toWorksheetJson(row), 201);
});

// List the active worksheets of the authenticated user.
worksheets.get("/", async (c) => {
  const userId = c.get("userId");
  const page = Math.max(1, Number.parseInt(c.req.query("page") ?? "1", 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(c.req.query("limit") ?? "10", 10) || 10),
  );
  const order = c.req.query("order") === "asc" ? "asc" : "desc";

  const db = drizzle(c.env.DB);
  const active = and(eq(worksheet.userId, userId), isNull(worksheet.deletedAt));

  // created_at has second precision. Add rowid as a tiebreaker so rows created
  // in the same second keep their insertion order.
  const orderBy =
    order === "asc"
      ? [asc(worksheet.createdAt), sql`rowid asc`]
      : [desc(worksheet.createdAt), sql`rowid desc`];

  const [rows, [countRow]] = await Promise.all([
    db
      .select()
      .from(worksheet)
      .where(active)
      .orderBy(...orderBy)
      .limit(limit)
      .offset((page - 1) * limit),
    db
      .select({ count: sql<number>`count(*)` })
      .from(worksheet)
      .where(active),
  ]);

  return c.json({
    worksheets: rows.map(toWorksheetJson),
    page,
    limit,
    total: Number(countRow?.count ?? 0),
  });
});

// Return one active worksheet owned by the authenticated user.
worksheets.get("/:id", async (c) => {
  const db = drizzle(c.env.DB);
  const row = await findActive(db, c.req.param("id"), c.get("userId"));
  return c.json(toWorksheetJson(row));
});

// Load one active worksheet by id for the given owner. Throw 404 when it
// does not exist or belongs to a different user. The same rule applies to
// every handler, so a caller cannot learn that a foreign worksheet exists.
async function findActive(db: ReturnType<typeof drizzle>, id: string, userId: string) {
  const [row] = await db
    .select()
    .from(worksheet)
    .where(
      and(
        eq(worksheet.id, id),
        eq(worksheet.userId, userId),
        isNull(worksheet.deletedAt),
      ),
    )
    .limit(1);
  if (!row) {
    throw new HTTPException(404, { message: "Worksheet not found" });
  }
  return row;
}

// Update the title. Only the owner can update.
worksheets.patch("/:id", async (c) => {
  const userId = c.get("userId");
  const id = c.req.param("id");
  const db = drizzle(c.env.DB);
  await findActive(db, id, userId);

  const title = await readTitle(c);
  if (title === null) {
    return c.json({ error: "title is required and must not be empty" }, 400);
  }

  // Filter by owner and deleted_at again. Another request may delete or
  // change the row between findActive and this UPDATE.
  const [updated] = await db
    .update(worksheet)
    .set({ title, updatedAt: new Date() })
    .where(
      and(
        eq(worksheet.id, id),
        eq(worksheet.userId, userId),
        isNull(worksheet.deletedAt),
      ),
    )
    .returning();

  // The row disappeared or was deleted while this request ran.
  if (!updated) {
    throw new HTTPException(404, { message: "Worksheet not found" });
  }
  return c.json(toWorksheetJson(updated));
});

// Soft delete. Only the owner can delete.
worksheets.delete("/:id", async (c) => {
  const userId = c.get("userId");
  const id = c.req.param("id");
  const db = drizzle(c.env.DB);
  await findActive(db, id, userId);

  // Filter by owner and deleted_at again. Another request may delete or
  // change the row between findActive and this UPDATE.
  const [updated] = await db
    .update(worksheet)
    .set({ deletedAt: new Date() })
    .where(
      and(
        eq(worksheet.id, id),
        eq(worksheet.userId, userId),
        isNull(worksheet.deletedAt),
      ),
    )
    .returning();

  // The row disappeared or was deleted while this request ran.
  if (!updated) {
    throw new HTTPException(404, { message: "Worksheet not found" });
  }
  return c.body(null, 204);
});

app.route("/api/worksheets", worksheets);

export default app;
