/**
 * OpenAPI document for the worksheets API.
 *
 * Serve it at /api/openapi.json. The docs page at /api/docs reads it.
 * The auth endpoints have their own spec from the Better Auth openAPI
 * plugin at /api/auth/reference (outside production).
 *
 * Keep this document in sync with the handlers in src/index.ts.
 */

// Reusable JSON schema for one worksheet.
const worksheetSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    title: { type: "string" },
    userId: { type: "string" },
    createdAt: { type: "string", format: "date-time" },
    updatedAt: { type: "string", format: "date-time" },
  },
  required: ["id", "title", "userId", "createdAt", "updatedAt"],
} as const;

// Reusable JSON schema for the list response.
const listSchema = {
  type: "object",
  properties: {
    worksheets: { type: "array", items: worksheetSchema },
    page: { type: "integer", minimum: 1 },
    limit: { type: "integer", minimum: 1, maximum: 100 },
    total: { type: "integer", minimum: 0 },
  },
  required: ["worksheets", "page", "limit", "total"],
} as const;

// Reusable JSON schema for the title in a request body.
const titleSchema = {
  type: "object",
  properties: {
    title: { type: "string", minLength: 1 },
  },
  required: ["title"],
} as const;

// Reusable JSON schema for an error response.
const errorSchema = {
  type: "object",
  properties: {
    error: { type: "string" },
  },
  required: ["error"],
} as const;

// Reusable response for a request without a session.
const unauthorizedResponse = {
  description: "No authenticated session.",
  content: { "application/json": { schema: errorSchema } },
} as const;

// Reusable response for a missing or foreign worksheet.
const notFoundResponse = {
  description: "Worksheet not found. The id is unknown, soft-deleted, or owned by another user.",
  content: { "application/json": { schema: errorSchema } },
} as const;

// Reusable response for an invalid title.
const badRequestResponse = {
  description: "The title is missing, empty, or not a string.",
  content: { "application/json": { schema: errorSchema } },
} as const;

export const openApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "Worksheets API",
    version: "0.1.0",
    description:
      "REST API for worksheets. Every endpoint requires a Better Auth session. " +
      "Send the session cookie or an Authorization bearer token. " +
      "A worksheet of another user is hidden with 404. " +
      "A delete is a soft delete: the worksheet disappears from all responses.",
  },
  servers: [{ url: "/" }],
  tags: [{ name: "worksheets" }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
      },
      cookieAuth: {
        type: "apiKey",
        in: "cookie",
        name: "better-auth.session_token",
      },
    },
    schemas: {
      Worksheet: worksheetSchema,
      WorksheetList: listSchema,
      TitleInput: titleSchema,
      Error: errorSchema,
    },
  },
  paths: {
    "/api/worksheets": {
      get: {
        tags: ["worksheets"],
        summary: "List the worksheets of the authenticated user",
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          {
            name: "page",
            in: "query",
            description: "Page number. Starts at 1. Defaults to 1.",
            schema: { type: "integer", minimum: 1 },
          },
          {
            name: "limit",
            in: "query",
            description: "Rows per page. 1 to 100. Defaults to 10.",
            schema: { type: "integer", minimum: 1, maximum: 100 },
          },
          {
            name: "order",
            in: "query",
            description: "Sort order by creation date. Defaults to desc.",
            schema: { type: "string", enum: ["asc", "desc"] },
          },
        ],
        responses: {
          200: {
            description: "One page of active worksheets.",
            content: { "application/json": { schema: listSchema } },
          },
          401: unauthorizedResponse,
        },
      },
      post: {
        tags: ["worksheets"],
        summary: "Create a worksheet",
        description: "The authenticated user becomes the owner.",
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        requestBody: {
          required: true,
          content: { "application/json": { schema: titleSchema } },
        },
        responses: {
          201: {
            description: "The worksheet was created.",
            content: { "application/json": { schema: worksheetSchema } },
          },
          400: badRequestResponse,
          401: unauthorizedResponse,
        },
      },
    },
    "/api/worksheets/{id}": {
      get: {
        tags: ["worksheets"],
        summary: "Return one worksheet",
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string" },
          },
        ],
        responses: {
          200: {
            description: "The worksheet.",
            content: { "application/json": { schema: worksheetSchema } },
          },
          401: unauthorizedResponse,
          404: notFoundResponse,
        },
      },
      patch: {
        tags: ["worksheets"],
        summary: "Update the title of one worksheet",
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string" },
          },
        ],
        requestBody: {
          required: true,
          content: { "application/json": { schema: titleSchema } },
        },
        responses: {
          200: {
            description: "The worksheet after the update.",
            content: { "application/json": { schema: worksheetSchema } },
          },
          400: badRequestResponse,
          401: unauthorizedResponse,
          404: notFoundResponse,
        },
      },
      delete: {
        tags: ["worksheets"],
        summary: "Soft delete one worksheet",
        description: "Sets deleted_at. The worksheet disappears from all responses.",
        security: [{ bearerAuth: [] }, { cookieAuth: [] }],
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string" },
          },
        ],
        responses: {
          204: { description: "The worksheet was deleted. The body is empty." },
          401: unauthorizedResponse,
          404: notFoundResponse,
        },
      },
    },
  },
} as const;
