import type { D1Migration } from "cloudflare:test";
import type { Bindings } from "../src/bindings";

// Typing for the `env` object that the Cloudflare Vitest plugin provides.
// The test bindings are declared in vitest.config.ts.
declare global {
  namespace Cloudflare {
    interface Env extends Bindings {
      // Test-only binding. See readD1Migrations() in vitest.config.ts.
      TEST_MIGRATIONS: D1Migration[];
    }
  }
}
