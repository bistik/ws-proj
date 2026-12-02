import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { type Context, Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { createAuth } from "./auth";
import type { Bindings } from "./bindings";
import { worksheet } from "./db/schema";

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

// Better Auth handler. It serves all endpoints under /api/auth.
app.on(["POST", "GET"], "/api/auth/**", (c) => {
  // Use the configured URL. If it is absent, use the request origin.
  const baseURL = c.env.BETTER_AUTH_URL ?? new URL(c.req.url).origin;
  const auth = createAuth(c.env, baseURL);
  return auth.handler(c.req.raw);
});

// Test endpoint only. Remove later.
app.get("/", (c) => c.json({ message: "Hello world" }));

// Worksheet routes. Every route requires an authenticated user.
const worksheets = new Hono<{
  Bindings: Bindings;
  Variables: WorksheetsVariables;
}>();

// Reject a request without a session. Otherwise store the user id.
worksheets.use("*", async (c, next) => {
  const baseURL = c.env.BETTER_AUTH_URL ?? new URL(c.req.url).origin;
  const auth = createAuth(c.env, baseURL);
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

  return c.json(row, 201);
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
    worksheets: rows,
    page,
    limit,
    total: Number(countRow?.count ?? 0),
  });
});

// Return one active worksheet owned by the authenticated user.
worksheets.get("/:id", async (c) => {
  const db = drizzle(c.env.DB);
  const [row] = await db
    .select()
    .from(worksheet)
    .where(
      and(
        eq(worksheet.id, c.req.param("id")),
        eq(worksheet.userId, c.get("userId")),
        isNull(worksheet.deletedAt),
      ),
    )
    .limit(1);

  if (!row) {
    throw new HTTPException(404, { message: "Worksheet not found" });
  }
  return c.json(row);
});

// Load one active worksheet by id. Throw 404 when it does not exist.
async function findActive(db: ReturnType<typeof drizzle>, id: string) {
  const [row] = await db
    .select()
    .from(worksheet)
    .where(and(eq(worksheet.id, id), isNull(worksheet.deletedAt)))
    .limit(1);
  if (!row) {
    throw new HTTPException(404, { message: "Worksheet not found" });
  }
  return row;
}

// Update the title. Only the owner can update.
worksheets.patch("/:id", async (c) => {
  const db = drizzle(c.env.DB);
  const row = await findActive(db, c.req.param("id"));
  if (row.userId !== c.get("userId")) {
    throw new HTTPException(403, { message: "Forbidden" });
  }

  const title = await readTitle(c);
  if (title === null) {
    return c.json({ error: "title is required and must not be empty" }, 400);
  }

  const [updated] = await db
    .update(worksheet)
    .set({ title, updatedAt: new Date() })
    .where(eq(worksheet.id, row.id))
    .returning();

  return c.json(updated);
});

// Soft delete. Only the owner can delete.
worksheets.delete("/:id", async (c) => {
  const db = drizzle(c.env.DB);
  const row = await findActive(db, c.req.param("id"));
  if (row.userId !== c.get("userId")) {
    throw new HTTPException(403, { message: "Forbidden" });
  }

  await db
    .update(worksheet)
    .set({ deletedAt: new Date() })
    .where(eq(worksheet.id, row.id));

  return c.body(null, 204);
});

app.route("/api/worksheets", worksheets);

export default app;
