import { applyD1Migrations, env } from "cloudflare:test";
import { beforeEach } from "vitest";

// The vitest plugin copies the bindings into process.env. Better Auth
// also reads BETTER_AUTH_TRUSTED_ORIGINS from there, so the copy would
// leak the test bindings into every request. Remove it. The per-request
// env binding stays the only source, as in production.
delete process.env.BETTER_AUTH_TRUSTED_ORIGINS;

// Apply the drizzle D1 migrations to the test database.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

// Clear the shared badge catalog before each test. The rows belong to
// every admin, so without this cleanup a test sees the badges of another
// test. Other tables keep the shared auth flow of index.test.ts.
const badgeTables = ["badge_setting", "badge_earning", "badge"];

beforeEach(async () => {
  for (const table of badgeTables) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
});
