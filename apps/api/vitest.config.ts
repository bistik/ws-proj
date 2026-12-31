import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Tests run inside the Workers runtime (workerd) with simulated bindings.
// See https://developers.cloudflare.com/workers/testing/vitest-integration/
export default defineConfig({
  plugins: [
    cloudflareTest(async () => {
      // Read the D1 migrations that drizzle-kit generated.
      const migrations = await readD1Migrations(
        path.join(import.meta.dirname, "drizzle"),
      );

      return {
        // No remote bindings. The tests run fully offline in CI.
        remoteBindings: false,
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          // Keep storage in memory. Do not write .wrangler state.
          persist: false,
          // Fixed test bindings. They override .dev.vars and wrangler vars,
          // so the suite is self-contained on every machine and in CI.
          bindings: {
            // Not "production". This enables the Better Auth OpenAPI docs.
            ENVIRONMENT: "test",
            // Base URL for public badge image URLs in tests.
            PUBLIC_BADGE_IMAGE_BASE_URL:
              "http://localhost:8787/api/dev/static",
            BETTER_AUTH_URL: "http://localhost:8787",
            // Long value. Better Auth requires at least 32 characters.
            BETTER_AUTH_SECRET: "unit-test-secret-value-that-is-long-enough",
            // The test requests send these origins: the admin app,
            // the mobile app scheme, and the Expo dev wildcard.
            BETTER_AUTH_TRUSTED_ORIGINS:
              "http://localhost:3000,xp://,exp://**",
            // Test-only binding. The setup file applies these migrations.
            TEST_MIGRATIONS: migrations,
            // Disable the sign-up captcha. The turnstile tests set
            // their own secret and mock the verification endpoint.
            TURNSTILE_SECRET_KEY: "",
            OPENCODE_API_KEY: "test-opencode-key",
            OPENCODE_MODEL: "mimo-v2.6-flash",
            OPENCODE_BASE_URL:
              "https://opencode.ai/inference/go/openai/v1",
          },
        },
      };
    }),
  ],
  test: {
    setupFiles: ["./test/setup.ts"],
    include: ["test/**/*.test.ts"],
  },
});
