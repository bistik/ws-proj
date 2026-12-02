/**
 * All API routes.
 *
 * The worksheets routes are zod-openapi routes. The document served at
 * /api/openapi.json is generated from their zod schemas. The security
 * schemes below are referenced by the routes in src/routes/worksheets.ts.
 */

import { OpenAPIHono } from "@hono/zod-openapi";
import type { Bindings } from "../bindings";
import authRoutes from "./auth";
import docsRoutes from "./docs";
import worksheetsRoutes from "./worksheets";

const routes = new OpenAPIHono<{ Bindings: Bindings }>();

// Better Auth handler. It serves all endpoints under /api/auth.
routes.route("/", authRoutes);

// Worksheets REST endpoints. Mounted at /api/worksheets. The OpenAPI
// document shows the full paths, with this mount prefix.
routes.route("/api/worksheets", worksheetsRoutes);

// Security schemes referenced by the routes in src/routes/worksheets.ts.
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

// OpenAPI document of the worksheets endpoints. Generated from the
// zod-openapi routes. It contains no auth endpoint. Better Auth serves
// its own spec at /api/auth/reference outside production.
routes.doc31("/api/openapi.json", {
  openapi: "3.1.0",
  info: {
    title: "Worksheets API",
    version: "0.1.0",
    description:
      "REST API for worksheets. Every endpoint requires a Better Auth " +
      "session. Send the session cookie or an Authorization bearer " +
      "token. A worksheet of another user is hidden with 404. A delete " +
      "is a soft delete: the worksheet disappears from all responses.",
  },
  servers: [{ url: "/" }],
  tags: [{ name: "worksheets", description: "Worksheets of the user." }],
});

// Interactive docs page. Reads /api/openapi.json.
routes.route("/", docsRoutes);

export default routes;
