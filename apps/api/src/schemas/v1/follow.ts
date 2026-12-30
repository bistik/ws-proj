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

// One follow request or accepted follow in a JSON response.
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

// Body of the incoming and outgoing pending request lists.
export const FollowRequestsListSchema = z
  .object({
    requests: z.array(FollowSchema),
  })
  .openapi("FollowRequestsList");

// Body of the follower list of the authenticated user.
export const FollowersListSchema = z
  .object({
    followers: z.array(UserSchema),
  })
  .openapi("FollowersList");

// Body of the following list of the authenticated user.
export const FollowingListSchema = z
  .object({
    following: z.array(UserSchema),
  })
  .openapi("FollowingList");

// Query parameters of the admin follow list endpoint.
export const FollowListQuerySchema = z.object({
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

// Body of the admin follow list response.
export const FollowListSchema = z
  .object({
    follows: z.array(FollowSchema),
    page: z.number().int().min(1),
    limit: z.number().int().min(1).max(100),
    total: z.number().int().min(0),
  })
  .openapi("FollowList");
