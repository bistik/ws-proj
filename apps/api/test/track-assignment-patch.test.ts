import { env } from "cloudflare:test";
import { describe, expect, test } from "vitest";
import app from "../src/index";

// Trusted origin declared in vitest.config.ts.
const ORIGIN = "http://localhost:3000";
// Base URL declared in vitest.config.ts.
const BASE_URL = "http://localhost:8787";

type TrackAssignment = {
  id: string;
  userId: string;
  trackId: string;
  isActive: boolean;
  status: "pending" | "accepted";
  acceptedAt: string | null;
  trackTitle?: string;
  createdAt: string;
  updatedAt: string;
};

type AssignmentListResponse = {
  assignments: TrackAssignment[];
  page: number;
  limit: number;
  total: number;
};

type TestUser = {
  token: string;
  userId: string;
};

// Build a JSON request with a trusted Origin header.
function jsonRequest(path: string, method: string, body?: unknown) {
  return new Request(`${BASE_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Origin: ORIGIN,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// Build an authenticated JSON request with a bearer token.
function authRequest(
  path: string,
  method: string,
  token: string,
  body?: unknown,
) {
  return new Request(`${BASE_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Origin: ORIGIN,
      Authorization: `Bearer ${token}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// Sign up a new user with a role and name.
async function signUp(role = "user", name = "Test User"): Promise<TestUser> {
  const email = `assignment-patch-${crypto.randomUUID()}@example.com`;
  const res = await app.request(
    jsonRequest("/api/auth/sign-up/email", "POST", {
      name,
      email,
      password: "password123",
    }),
    undefined,
    env,
  );
  expect(res.status, "sign-up must create the user").toBe(200);
  const body = await res.json<{ token: string; user: { id: string } }>();
  if (role !== "user") {
    await env.DB.prepare("UPDATE user SET role = ?, email_verified = 1 WHERE id = ?")
      .bind(role, body.user.id)
      .run();
  }
  return { token: body.token, userId: body.user.id };
}

// Create one accepted mutual follow between two users.
async function mutualFollow(requester: TestUser, addressee: TestUser) {
  const pendingRes = await app.request(
    authRequest("/api/v1/follows", "POST", requester.token, {
      addresseeId: addressee.userId,
    }),
    undefined,
    env,
  );
  expect(pendingRes.status, "POST /api/v1/follows").toBe(201);
  const pending = await pendingRes.json<{ id: string }>();
  const acceptRes = await app.request(
    authRequest(`/api/v1/follows/${pending.id}`, "PATCH", addressee.token, {
      accepted: true,
    }),
    undefined,
    env,
  );
  expect(acceptRes.status, "PATCH /api/v1/follows/{id}").toBe(200);
}

// Create one track for the given user.
async function createTrack(token: string, title: string) {
  const res = await app.request(
    authRequest("/api/v1/tracks", "POST", token, { title }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/tracks must create the track").toBe(201);
  return res.json<{ id: string; title: string }>();
}

// Share an owned track with a target user and expect 201.
async function sharedTrack(token: string, trackId: string, userId: string) {
  const res = await app.request(
    authRequest(`/api/v1/tracks/${trackId}/assignments`, "POST", token, {
      userId,
    }),
    undefined,
    env,
  );
  expect(res.status, "POST /api/v1/tracks/{id}/assignments").toBe(201);
  return res.json<TrackAssignment>();
}

// Update one assignment status through PATCH.
function patchStatus(
  token: string,
  id: string,
  status: "accepted" | "declined",
) {
  return app.request(
    authRequest(`/api/v1/tracks/assignments/${id}`, "PATCH", token, {
      status,
    }),
    undefined,
    env,
  );
}

// Fetch one assignment as the authenticated user.
function getAssignment(token: string, id: string) {
  return app.request(
    authRequest(`/api/v1/tracks/assignments/${id}`, "GET", token),
    undefined,
    env,
  );
}

// Read all assignments of one user.
async function listAssignments(token: string) {
  const res = await app.request(
    authRequest("/api/v1/tracks/assignments?limit=100", "GET", token),
    undefined,
    env,
  );
  expect(res.status, "GET /api/v1/tracks/assignments").toBe(200);
  return res.json<AssignmentListResponse>();
}

// Request the latest track outline.
function getLatest(token: string) {
  return app.request(
    authRequest("/api/v1/tracks/assignments/latest", "GET", token),
    undefined,
    env,
  );
}

type OpenApiSchema = {
  $ref?: string;
  properties?: Record<string, unknown>;
  allOf?: OpenApiSchema[];
  oneOf?: OpenApiSchema[];
  anyOf?: OpenApiSchema[];
};

type OpenApiSpec = {
  paths: Record<
    string,
    Record<
      string,
      {
        requestBody?: {
          content?: {
            "application/json"?: { schema?: OpenApiSchema };
          };
        };
        responses?: Record<string, unknown>;
      }
    >
  >;
  components?: { schemas?: Record<string, OpenApiSchema> };
};

// Check that a JSON schema exposes one property, also through $ref.
function hasSchemaProperty(
  schema: OpenApiSchema | undefined,
  property: string,
  spec: OpenApiSpec,
  seen = new Set<string>(),
): boolean {
  if (schema === undefined) {
    return false;
  }
  if (schema.$ref?.startsWith("#/components/schemas/")) {
    const name = schema.$ref.slice("#/components/schemas/".length);
    if (!seen.has(name)) {
      seen.add(name);
      if (
        hasSchemaProperty(
          spec.components?.schemas?.[name],
          property,
          spec,
          seen,
        )
      ) {
        return true;
      }
    }
  }
  if (schema.properties !== undefined && property in schema.properties) {
    return true;
  }
  for (const branch of [
    ...(schema.allOf ?? []),
    ...(schema.oneOf ?? []),
    ...(schema.anyOf ?? []),
  ]) {
    if (hasSchemaProperty(branch, property, spec, seen)) {
      return true;
    }
  }
  return false;
}

describe("track assignment PATCH status updates", () => {
  test("accepts a pending share and clears the previous current assignment", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const firstTrack = await createTrack(alice.token, "First");
    const secondTrack = await createTrack(alice.token, "Second");

    const firstPending = await sharedTrack(
      alice.token,
      firstTrack.id,
      bob.userId,
    );
    const firstRes = await patchStatus(bob.token, firstPending.id, "accepted");
    expect(firstRes.status).toBe(200);
    const first = await firstRes.json<TrackAssignment>();
    expect(first).toMatchObject({
      id: firstPending.id,
      status: "accepted",
      isActive: true,
      trackTitle: "First",
    });
    expect(typeof first.acceptedAt).toBe("string");

    const secondPending = await sharedTrack(
      alice.token,
      secondTrack.id,
      bob.userId,
    );
    const secondRes = await patchStatus(
      bob.token,
      secondPending.id,
      "accepted",
    );
    expect(secondRes.status).toBe(200);
    const second = await secondRes.json<TrackAssignment>();
    expect(second).toMatchObject({
      id: secondPending.id,
      status: "accepted",
      isActive: true,
      trackTitle: "Second",
    });

    const firstAfterRes = await getAssignment(bob.token, first.id);
    expect(firstAfterRes.status).toBe(200);
    expect(await firstAfterRes.json<TrackAssignment>()).toMatchObject({
      id: first.id,
      isActive: false,
    });

    const latestRes = await getLatest(bob.token);
    expect(latestRes.status).toBe(200);
    expect(await latestRes.json<{ trackId: string }>()).toMatchObject({
      trackId: secondTrack.id,
    });
  });

  test("declines a pending share with 204 and soft-deletes the row", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");
    const pending = await sharedTrack(alice.token, track.id, bob.userId);

    const res = await patchStatus(bob.token, pending.id, "declined");

    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");

    const row = await env.DB.prepare(
      "SELECT deleted_at AS deletedAt FROM track_assignment WHERE id = ?",
    )
      .bind(pending.id)
      .first<{ deletedAt: number | null }>();
    expect(row?.deletedAt).not.toBeNull();

    const hidden = await getAssignment(bob.token, pending.id);
    expect(hidden.status).toBe(404);

    const list = await listAssignments(bob.token);
    expect(list.assignments.map((item) => item.id)).not.toContain(pending.id);
  });

  test("rejects missing, foreign, accepted, and soft-deleted rows with 404", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    const carol = await signUp("user", "Carol Other");
    await mutualFollow(alice, bob);
    const acceptedTrack = await createTrack(alice.token, "Accepted");
    const deletedTrack = await createTrack(alice.token, "Deleted");
    const foreignTrack = await createTrack(alice.token, "Foreign");

    const accepted = await sharedTrack(
      alice.token,
      acceptedTrack.id,
      bob.userId,
    );
    await env.DB.prepare(
      "UPDATE track_assignment SET accepted_at = unixepoch(), " +
        "updated_at = unixepoch() WHERE id = ?",
    )
      .bind(accepted.id)
      .run();

    const deleted = await sharedTrack(alice.token, deletedTrack.id, bob.userId);
    await env.DB.prepare(
      "UPDATE track_assignment SET deleted_at = unixepoch(), " +
        "updated_at = unixepoch() WHERE id = ?",
    )
      .bind(deleted.id)
      .run();

    const foreign = await sharedTrack(alice.token, foreignTrack.id, bob.userId);

    const cases: Array<[string, string, string]> = [
      ["missing", crypto.randomUUID(), bob.token],
      ["foreign", foreign.id, carol.token],
      ["accepted", accepted.id, bob.token],
      ["soft-deleted", deleted.id, bob.token],
    ];

    for (const status of ["accepted", "declined"] as const) {
      for (const [label, id, token] of cases) {
        const res = await patchStatus(token, id, status);
        expect(res.status, `${status} ${label}`).toBe(404);
        expect(res.headers.get("content-type"), `${status} ${label}`).toContain(
          "application/json",
        );
      }
    }
  });

  test("keeps the isActive update after accepting a status", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const track = await createTrack(alice.token, "Math");
    const pending = await sharedTrack(alice.token, track.id, bob.userId);
    const accepted = await patchStatus(bob.token, pending.id, "accepted");
    expect(accepted.status).toBe(200);

    const res = await app.request(
      authRequest(
        `/api/v1/tracks/assignments/${pending.id}`,
        "PATCH",
        bob.token,
        {
          isActive: false,
        },
      ),
      undefined,
      env,
    );

    expect(res.status).toBe(200);
    expect(await res.json<TrackAssignment>()).toMatchObject({
      id: pending.id,
      isActive: false,
    });
  });

  test("removes the POST accept and decline action routes", async () => {
    const alice = await signUp("teacher", "Alice Owner");
    const bob = await signUp("user", "Bob Learner");
    await mutualFollow(alice, bob);
    const acceptTrack = await createTrack(alice.token, "Accept");
    const declineTrack = await createTrack(alice.token, "Decline");
    const acceptPending = await sharedTrack(
      alice.token,
      acceptTrack.id,
      bob.userId,
    );
    const declinePending = await sharedTrack(
      alice.token,
      declineTrack.id,
      bob.userId,
    );

    const acceptRes = await app.request(
      authRequest(
        `/api/v1/tracks/assignments/${acceptPending.id}/accept`,
        "POST",
        bob.token,
      ),
      undefined,
      env,
    );
    expect(acceptRes.status).toBe(404);

    const declineRes = await app.request(
      authRequest(
        `/api/v1/tracks/assignments/${declinePending.id}/decline`,
        "POST",
        bob.token,
      ),
      undefined,
      env,
    );
    expect(declineRes.status).toBe(404);

    const list = await listAssignments(bob.token);
    expect(list.assignments.map((item) => item.id).sort()).toEqual(
      [acceptPending.id, declinePending.id].sort(),
    );
    expect(list.assignments.every((item) => item.status === "pending")).toBe(
      true,
    );
  });

  test("documents PATCH status updates and no action routes in OpenAPI", async () => {
    const res = await app.request(
      jsonRequest("/api/openapi.json", "GET"),
      undefined,
      env,
    );
    expect(res.status).toBe(200);
    const spec = await res.json<OpenApiSpec>();

    expect(
      spec.paths["/api/v1/tracks/assignments/{id}/accept"],
    ).toBeUndefined();
    expect(
      spec.paths["/api/v1/tracks/assignments/{id}/decline"],
    ).toBeUndefined();

    const patch = spec.paths["/api/v1/tracks/assignments/{id}"]?.patch;
    expect(patch).toBeDefined();
    const schema = patch?.requestBody?.content?.["application/json"]?.schema;
    expect(hasSchemaProperty(schema, "status", spec)).toBe(true);
    expect(hasSchemaProperty(schema, "isActive", spec)).toBe(true);
    expect(patch?.responses?.["204"]).toBeDefined();
  });
});
