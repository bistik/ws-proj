/**
 * Version 1 of the API.
 *
 * This app is mounted at /api/v1 by src/routes/index.ts. Add new
 * resources of version 1 here. A future version 2 gets its own folder,
 * src/routes/v2, and lives side by side with this one. A client can
 * stay on version 1 while version 2 is built.
 */

import { OpenAPIHono } from "@hono/zod-openapi";
import type { Bindings } from "../../bindings";
import questionsRoutes from "./questions";
import worksheetsRoutes from "./worksheets";

const v1Routes = new OpenAPIHono<{ Bindings: Bindings }>();

// Worksheets REST endpoints. Served at /api/v1/worksheets.
v1Routes.route("/worksheets", worksheetsRoutes);

// Questions REST endpoints. Served at /api/v1/worksheets/{worksheetId}/
// questions. They are plain Hono routes, so the OpenAPI document at
// /api/openapi.json keeps the worksheets paths only.
v1Routes.route("/", questionsRoutes);

export default v1Routes;
