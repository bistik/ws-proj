/**
 * Version 1 of the notifications REST endpoints.
 *
 * A user reads and marks only their own notifications. A notification
 * of another user is hidden with 404.
 */

import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import {
  listNotifications,
  type NotificationWithActor,
} from "../../db/notification/get-notification";
import { markNotificationRead } from "../../db/notification/mutate-notification";
import { httpError } from "../../http-error";
import type { Env } from "./session";
import { ErrorSchema, IdParamsSchema } from "../../schemas/v1/worksheet";
import {
  NotificationListSchema,
  NotificationSchema,
  UpdateNotificationInputSchema,
} from "../../schemas/v1/notification";

const notifications = new OpenAPIHono<Env>();

// Both security schemes below are defined in src/routes/index.ts.
// A request must satisfy bearerAuth or cookieAuth.
const security: Array<Record<string, string[]>> = [
  { bearerAuth: [] },
  { cookieAuth: [] },
];

// Convert one notification row to JSON.
function toNotificationJson(row: NotificationWithActor) {
  return {
    id: row.id,
    type: row.type as
      | "follow_request"
      | "track_share_request"
      | "follow_request_accepted"
      | "follow_request_declined"
      | "track_share_request_accepted"
      | "track_share_request_declined",
    entityId: row.entityId,
    actorId: row.actorId,
    actor: row.actor,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

const listRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["notifications"],
  summary: "List the notifications of the authenticated user",
  description:
    "Includes request and result notification types with the actor " +
    "summary. Newest first.",
  security,
  responses: {
    200: {
      description:
        "The notifications of the caller with the actor summary, " +
        "newest first.",
      content: { "application/json": { schema: NotificationListSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

notifications.openapi(listRoute, async (c) => {
  const rows = await listNotifications(c.get("db"), c.get("userId"));
  return c.json({ notifications: rows.map(toNotificationJson) }, 200);
});

const updateRoute = createRoute({
  method: "patch",
  path: "/{id}",
  tags: ["notifications"],
  summary: "Mark one notification read",
  description: "Only the recipient can mark a notification read.",
  security,
  request: {
    params: IdParamsSchema,
    body: {
      required: true,
      content: {
        "application/json": { schema: UpdateNotificationInputSchema },
      },
    },
  },
  responses: {
    200: {
      description: "The notification after it was marked read.",
      content: { "application/json": { schema: NotificationSchema } },
    },
    400: {
      description: "The body values are invalid.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    401: {
      description: "No authenticated session.",
      content: { "application/json": { schema: ErrorSchema } },
    },
    404: {
      description:
        "Notification not found. The id is unknown or belongs to " +
        "another user.",
      content: { "application/json": { schema: ErrorSchema } },
    },
  },
});

notifications.openapi(updateRoute, async (c) => {
  const { id } = c.req.valid("param");
  c.req.valid("json");
  const row = await markNotificationRead(c.get("db"), {
    id,
    userId: c.get("userId"),
    readAt: new Date(),
  });
  if (!row) {
    throw httpError(404, "Notification not found");
  }
  return c.json(toNotificationJson(row), 200);
});

export default notifications;
