/**
 * Zod schemas for version 1 of the notifications API.
 */

import { z } from "@hono/zod-openapi";

// Body of the notification update endpoint.
export const UpdateNotificationInputSchema = z
  .object({
    read: z.literal(true).openapi({
      example: true,
      description: "Set to true to mark the notification read.",
    }),
  })
  .openapi("UpdateNotificationInput");

// One in-app notification in a JSON response.
export const NotificationSchema = z
  .object({
    id: z.string().openapi({ example: "e7a1c4b2-3d56-4f8e-9a0b-1c2d3e4f5a6b" }),
    type: z
      .enum(["follow_request", "track_share_request"])
      .openapi({ example: "follow_request" }),
    entityId: z.string().openapi({
      example: "b3f9c2e0-8c11-7a2d-9e4f-1a2b3c4d5e6f",
    }),
    actorId: z.string().openapi({
      example: "0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d",
    }),
    readAt: z
      .string()
      .nullable()
      .openapi({ format: "date-time", example: null }),
    createdAt: z.string().openapi({ format: "date-time" }),
  })
  .openapi("Notification");

// Body of the notification list of the authenticated user.
export const NotificationListSchema = z
  .object({
    notifications: z.array(NotificationSchema),
  })
  .openapi("NotificationList");
