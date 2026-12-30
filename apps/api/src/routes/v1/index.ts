/**
 * Version 1 of the API.
 *
 * This app is mounted at /api/v1 by src/routes/index.ts. Add new
 * resources of version 1 here. A future version 2 gets its own folder,
 * src/routes/v2, and lives side by side with this one. A client can
 * stay on version 1 while version 2 is built.
 *
 * Every endpoint of version 1 lives under /worksheets, /units,
 * /tracks, /badges, /badge-settings, /badge-earnings, /users, or
 * /llm-calls: the worksheets resource, its questions and submissions
 * sub-resources, the units, tracks, badges, badge-settings,
 * badge-earnings, users, and llm-calls resources. The session middleware
 * in session.ts runs once for all routers. It stores the user id and the
 * Drizzle instance in the Hono context. A request to any other path
 * under /api/v1 matches no route and no middleware, so it answers
 * with 404, not 401.
 */

import { OpenAPIHono } from "@hono/zod-openapi";
import badgeEarningsRoutes from "./badge-earnings";
import badgeSettingsRoutes from "./badge-settings";
import badgesRoutes from "./badges";
import followsRoutes from "./follows";
import llmCallsRoutes from "./llm-calls";
import notificationsRoutes from "./notifications";
import questionsRoutes from "./questions";
import { requireSession, type Env } from "./session";
import submissionsRoutes from "./submissions";
import trackAssignmentsRoutes from "./track-assignments";
import tracksRoutes from "./tracks";
import unitsRoutes from "./units";
import usersRoutes from "./users";
import worksheetsRoutes from "./worksheets";

const v1Routes = new OpenAPIHono<Env>();

// Reject requests without a session. This is the only session check of
// version 1. The resource routers register no own middleware, so a
// request authenticates once, not twice.
v1Routes.use("/worksheets/*", requireSession);
v1Routes.use("/units/*", requireSession);
v1Routes.use("/tracks/*", requireSession);
v1Routes.use("/badges/*", requireSession);
v1Routes.use("/badge-settings/*", requireSession);
v1Routes.use("/badge-earnings/*", requireSession);
v1Routes.use("/users/*", requireSession);
v1Routes.use("/llm-calls/*", requireSession);
v1Routes.use("/follows/*", requireSession);
v1Routes.use("/notifications/*", requireSession);

// Worksheets REST endpoints. Served at /api/v1/worksheets.
v1Routes.route("/worksheets", worksheetsRoutes);

// Units REST endpoints. Served at /api/v1/units.
v1Routes.route("/units", unitsRoutes);

// Track assignment REST endpoints. Served at
// /api/v1/tracks/assignments. Mount before the tracks router so the
// static assignments segment is not read as a track id.
v1Routes.route("/tracks/assignments", trackAssignmentsRoutes);

// Tracks REST endpoints. Served at /api/v1/tracks. The track units
// sub-resource lives at /api/v1/tracks/{id}/units.
v1Routes.route("/tracks", tracksRoutes);

// Badges REST endpoints. Served at /api/v1/badges. They are zod-openapi
// routes, so the OpenAPI document at /api/openapi.json shows them
// beside the units paths.
v1Routes.route("/badges", badgesRoutes);

// Shared badge setting REST endpoints. Served at
// /api/v1/badge-settings. They are zod-openapi routes too.
v1Routes.route("/badge-settings", badgeSettingsRoutes);

// Questions REST endpoints. Served at /api/v1/worksheets/{worksheetId}/
// questions. They are zod-openapi routes, so the OpenAPI document at
// /api/openapi.json shows them beside the worksheets paths.
v1Routes.route("/", questionsRoutes);

// Submissions REST endpoints. Served at /api/v1/worksheets/
// {worksheetId}/submissions. They are zod-openapi routes too, so the
// OpenAPI document shows them beside the questions paths.
v1Routes.route("/", submissionsRoutes);

// Badge-earnings REST endpoints. Served at /api/v1/badge-earnings.
// They are zod-openapi routes, so the OpenAPI document at
// /api/openapi.json shows them beside the badges paths.
v1Routes.route("/badge-earnings", badgeEarningsRoutes);

// Users REST endpoints. Served at /api/v1/users. They are zod-openapi
// routes, so the OpenAPI document shows them beside the other paths.
v1Routes.route("/users", usersRoutes);

// LLM call audit REST endpoints. Served at /api/v1/llm-calls. They are
// zod-openapi routes, so the OpenAPI document shows them beside the
// other paths.
v1Routes.route("/llm-calls", llmCallsRoutes);

// Follow REST endpoints. Served at /api/v1/follows.
v1Routes.route("/follows", followsRoutes);

// Notification REST endpoints. Served at /api/v1/notifications.
v1Routes.route("/notifications", notificationsRoutes);

export default v1Routes;
