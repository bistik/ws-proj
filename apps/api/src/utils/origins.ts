import type { Bindings } from "../bindings";

// Parses the comma-separated BETTER_AUTH_TRUSTED_ORIGINS binding.
export function parseTrustedOrigins(env: Bindings): string[] {
  return (env.BETTER_AUTH_TRUSTED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}
