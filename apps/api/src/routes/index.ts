/**
 * All API routes.
 *
 * The units, worksheets, questions, and submissions routes are
 * zod-openapi routes. The document served at /api/openapi.json is
 * generated from their zod schemas. The security schemes below are
 * referenced by the routes in src/routes/v1.
 */

import { OpenAPIHono } from "@hono/zod-openapi";
import type { Bindings } from "../bindings";
import { httpError } from "../http-error";
import authRoutes from "./auth";
import devRoutes from "./dev";
import docsRoutes from "./docs";
import v1Routes from "./v1";

const routes = new OpenAPIHono<{ Bindings: Bindings }>();

// Better Auth handler. It serves all endpoints under /api/auth.
routes.route("/", authRoutes);

// Version 1 of the API. Served under /api/v1.
routes.route("/api/v1", v1Routes);

// Security schemes referenced by the routes in src/routes/v1.
routes.openAPIRegistry.registerComponent("securitySchemes", "bearerAuth", {
  type: "http",
  scheme: "bearer",
  description: "Bearer token from the sign-in response.",
});
routes.openAPIRegistry.registerComponent("securitySchemes", "cookieAuth", {
  type: "apiKey",
  in: "cookie",
  name: "better-auth.session_token",
  description: "Session cookie set by the sign-in response.",
});

// OpenAPI document of the version 1 endpoints. Generated from the
// zod-openapi routes of the units, the worksheets, the questions, and
// the submissions. It contains no auth endpoint. Better Auth serves its
// own spec at /api/auth/reference outside production. The spec is
// enabled outside production only, like the docs page at /api/docs.
routes.use("/api/openapi.json", async (c, next) => {
  if (c.env.ENVIRONMENT === "production") {
    throw httpError(404, "Not Found");
  }
  await next();
});
routes.doc31("/api/openapi.json", {
  openapi: "3.1.0",
  info: {
    title: "Worksheets API",
    version: "1.0.0",
    description:
      "Version 1 of the REST API for worksheets, their questions, and " +
      "their submissions. A unit groups worksheets of the same type. " +
      "Every endpoint requires a Better Auth " +
      "session. Send the session cookie or an Authorization bearer " +
      "token. A worksheet of another user is hidden with 404. A " +
      "delete is a soft delete: the worksheet or question disappears " +
      "from all responses. One learner holds one submission per " +
      "worksheet and answers each question once.",
  },
  servers: [{ url: "/" }],
  tags: [
    { name: "worksheets", description: "Worksheets of the user." },
    { name: "units", description: "Units of the user." },
    { name: "questions", description: "Questions of a worksheet." },
    { name: "submissions", description: "Submissions of a worksheet." },
    { name: "follows", description: "Mutual follows and follow requests." },
    {
      name: "notifications",
      description: "In-app notifications of the user.",
    },
  ],
});

// Development-only static files from the public R2 bucket.
routes.route("/", devRoutes);

// Interactive docs page. Reads /api/openapi.json.
routes.route("/", docsRoutes);

export default routes;
