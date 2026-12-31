/**
 * Zod schemas for version 1 of the users API.
 */

import { z } from "@hono/zod-openapi";

// Query parameters of the user list endpoint.
export const UserListQuerySchema = z.object({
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
  search: z
    .string()
    .optional()
    .openapi({
      example: "alice",
      description: "Match the name or the email, case-insensitively.",
    }),
  searchField: z
    .enum(["name", "email"])
    .optional()
    .openapi({
      description:
        "Match only the name or only the email. Omit to match both.",
    }),
});

// One user in a JSON response. Private fields are not here.
export const UserSchema = z
  .object({
    id: z.string().openapi({ example: "0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d" }),
    name: z.string().openapi({ example: "Alice Owner" }),
    email: z.string().openapi({ example: "alice@example.com" }),
    role: z.string().openapi({ example: "user" }),
  })
  .openapi("User");

// One user in the admin detail response.
export const UserDetailSchema = z
  .object({
    id: z.string().openapi({ example: "0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d" }),
    name: z.string().openapi({ example: "Alice Owner" }),
    email: z.string().openapi({ example: "alice@example.com" }),
    role: z.string().openapi({ example: "user" }),
  })
  .openapi("UserDetail");

// Body of the user list response.
export const UserListSchema = z
  .object({
    users: z.array(UserSchema),
    page: z.number().int().min(1),
    limit: z.number().int().min(1).max(100),
    total: z.number().int().min(0),
  })
  .openapi("UserList");
