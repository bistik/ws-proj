/**
 * Zod schemas for version 1 of the LLM call audit API.
 */

import { z } from "@hono/zod-openapi";

// Query parameters of the LLM call list endpoint.
export const LlmCallListQuerySchema = z.object({
  page: z.coerce
    .number()
    .int()
    .min(1)
    .default(1)
    .openapi({ example: 1, description: "Page number. Starts at 1." }),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .default(10)
    .openapi({ example: 10, description: "Rows per page. 1 to 100." }),
  order: z
    .enum(["asc", "desc"])
    .default("desc")
    .openapi({
      example: "desc",
      description: "Sort order by creation date.",
    }),
});

// One LLM call audit row in a JSON response.
export const LlmCallSchema = z
  .object({
    id: z.string().openapi({ example: "0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d" }),
    userId: z.string().openapi({ example: "0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d" }),
    kind: z.string().openapi({ example: "generate" }),
    worksheetId: z.string().openapi({ example: "b3f9c2e0-8c11-7a2d-9e4f-1a2b3c4d5e6f" }),
    sourceQuestionId: z.string().openapi({ example: "c4d0e1f2-9d22-8b3c-af50-2b3c4d5e6f70" }),
    resultQuestionId: z.string().nullable().openapi({
      example: "d5e1f2a3-0e33-9c4d-b061-3c4d5e6f7081",
      description: "Generated question. Null when the call failed.",
    }),
    model: z.string().openapi({ example: "test-model" }),
    status: z.string().openapi({ example: "success" }),
    inputTokens: z.number().int().nullable().openapi({ example: 120 }),
    outputTokens: z.number().int().nullable().openapi({ example: 80 }),
    durationMs: z.number().int().nullable().openapi({ example: 950 }),
    createdAt: z.string().openapi({ format: "date-time" }),
  })
  .openapi("LlmCall");

// Body of the LLM call list response.
export const LlmCallListSchema = z
  .object({
    llmCalls: z.array(LlmCallSchema),
    page: z.number().int().min(1),
    limit: z.number().int().min(1).max(100),
    total: z.number().int().min(0),
  })
  .openapi("LlmCallList");
