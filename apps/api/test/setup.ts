import { applyD1Migrations, env } from "cloudflare:test";

// Apply the drizzle D1 migrations to the test database.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
