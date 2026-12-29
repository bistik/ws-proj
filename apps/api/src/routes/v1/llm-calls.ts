/**
 * Version 1 of the LLM call audit REST endpoints.
 *
 * This app is mounted at /api/v1/llm-calls by src/routes/v1/index.ts.
 * Every route requires a Better Auth session.
 */

import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import {
  listLlmCalls,
  type LlmCallRow,
} from "../../db/llm-call/list-llm-calls";
import { assertPermission, type Env } from "./session";
import { ErrorSchema } from "../../schemas/v1/worksheet";
import {
  LlmCallListQuerySchema,
  LlmCallListSchema,
} from "../../schemas/v1/llm-call";

const llmCalls = new OpenAPIHono<Env>();

// Both security schemes below are defined in src/routes/index.ts.
// A request must satisfy bearerAuth or cookieAuth.
const security: Array<Record<string, string[]>> = [
  { bearerAuth: [] },
  { cookieAuth: [] },
];

// Convert one LLM call row to JSON.
function toLlmCallJson(row: LlmCallRow) {
  return {
    id: row.id,
    userId: row.userId,
    kind: row.kind,
    worksheetId: row.worksheetId,
    sourceQuestionId: row.sourceQuestionId,
    resultQuestionId: row.resultQuestionId,
    model: row.model,
    status: row.status,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    durationMs: row.durationMs,
    createdAt: row.createdAt.toISOString(),
  };
}

const listRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["llm-calls"],
  summary: "List LLM call audit rows",
  description:
    "Admin only. Lists all rows across all users, newest first by default.",
  security,
  request: { query: LlmCallListQuerySchema },
  responses: {
    200: {
      description: "One page of LLM call audit rows.",
      content: { "application/json": { schema: LlmCallListSchema } },
    },
    400: {
      description: "The query values are invalid.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    403: {
      description: "The authenticated caller is not an admin.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

llmCalls.openapi(listRoute, async (c) => {
  assertPermission(c, { user: ["list"] });
  const { page, limit, order } = c.req.valid("query");
  const db = c.get("db");
  const { rows, total } = await listLlmCalls(db, { page, limit, order });
  return c.json(
    { llmCalls: rows.map((row) => toLlmCallJson(row)), page, limit, total },
    200,
  );
});

export default llmCalls;
