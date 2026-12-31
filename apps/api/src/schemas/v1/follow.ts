/**
 * Zod schemas for version 1 of the follows API.
 */

import { z } from "@hono/zod-openapi";
import { UserSchema } from "./user";

// Body of the follow request create endpoint.
export const CreateFollowRequestInputSchema = z
  .object({
    addresseeId: z
      .string()
      .openapi({ example: "0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d" }),
  })
  .openapi("CreateFollowRequestInput");

// Body of the follow update endpoint. Accepting is the only update.
export const UpdateFollowInputSchema = z
  .object({
    accepted: z.literal(true).openapi({
      example: true,
      description:
        "Set to true to accept a pending request. The server sets " +
        "acceptedAt.",
    }),
  })
  .openapi("UpdateFollowInput");

// One follow in a mutation response.
export const FollowSchema = z
  .object({
    id: z.string().openapi({ example: "e7a1c4b2-3d56-4f8e-9a0b-1c2d3e4f5a6b" }),
    requesterId: z.string().openapi({
      example: "0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d",
    }),
    addresseeId: z.string().openapi({
      example: "b3f9c2e0-8c11-7a2d-9e4f-1a2b3c4d5e6f",
    }),
    status: z.enum(["pending", "accepted"]).openapi({ example: "pending" }),
    acceptedAt: z
      .string()
      .nullable()
      .openapi({ format: "date-time", example: null }),
    createdAt: z.string().openapi({ format: "date-time" }),
  })
  .openapi("Follow");

// One follow in a list response with both user summaries.
export const FollowWithUsersSchema = FollowSchema.extend({
  requester: UserSchema,
  addressee: UserSchema,
  activeTrackId: z
    .string()
    .nullable()
    .openapi({ example: "b3f9c2e0-8c11-7a2d-9e4f-1a2b3c4d5e6f" }),
  activeTrackTitle: z
    .string()
    .nullable()
    .openapi({ example: "Math" }),
}).openapi("FollowWithUsers");

// Query parameters of the follow list endpoint.
export const FollowListQuerySchema = z.object({
  view: z
    .enum(["incoming", "outgoing", "accepted", "all"])
    .openapi({
      example: "incoming",
      description:
        "incoming lists the pending requests of the caller as addressee. " +
        "outgoing lists the pending requests of the caller as requester. " +
        "accepted lists the accepted mutual follows of the caller with " +
        "the peer's current track fields. " +
        "all lists all follows and requires the admin role.",
    }),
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

// One accepted follow peer of a user.
export const FollowPeerSchema = z
  .object({
    id: z.string().openapi({ example: "0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d" }),
    name: z.string().openapi({ example: "Alice Owner" }),
    email: z.string().openapi({ example: "alice@example.com" }),
  })
  .openapi("FollowPeer");

// Body of the accepted follows response of one user.
export const FollowPeerListSchema = z
  .object({
    follows: z.array(FollowPeerSchema),
  })
  .openapi("FollowPeerList");

// Body of the follow list response.
export const FollowListSchema = z
  .object({
    follows: z.array(FollowWithUsersSchema),
    page: z.number().int().min(1),
    limit: z.number().int().min(1).max(100),
    total: z.number().int().min(0),
  })
  .openapi("FollowList");
