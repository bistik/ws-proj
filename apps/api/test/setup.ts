import { applyD1Migrations, env } from "cloudflare:test";

// The vitest plugin copies the bindings into process.env. Better Auth
// also reads BETTER_AUTH_TRUSTED_ORIGINS from there, so the copy would
// leak the test bindings into every request. Remove it. The per-request
// env binding stays the only source, as in production.
delete process.env.BETTER_AUTH_TRUSTED_ORIGINS;

// Apply the drizzle D1 migrations to the test database.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
