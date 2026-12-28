import { expo } from "@better-auth/expo";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin, bearer, openAPI } from "better-auth/plugins";
import { drizzle } from "drizzle-orm/d1";
import { ac, roles } from "@ws-proj/auth-permissions";
import type { Bindings } from "./bindings";
import * as schema from "./db/schema";
import { parseTrustedOrigins } from "./utils/origins";

// Build a Better Auth instance for a request. Use the configured URL.
// If it is absent, use the request origin.
export function buildAuth(env: Bindings, url: string) {
  const baseURL = env.BETTER_AUTH_URL ?? new URL(url).origin;
  return createAuth(env, baseURL);
}

/**
 * Creates a Better Auth instance.
 * Call it per request because Workers bindings are only available at runtime.
 */
export function createAuth(env: Bindings, baseURL: string) {
  const db = drizzle(env.DB, { schema });

  // Add Google only when both credentials are present.
  const socialProviders =
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? {
          google: {
            clientId: env.GOOGLE_CLIENT_ID,
            clientSecret: env.GOOGLE_CLIENT_SECRET,
          },
        }
      : {};

  return betterAuth({
    baseURL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: parseTrustedOrigins(env),
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema,
    }),
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
    },
    socialProviders,
    // In production the admin app runs on admin.icecreambat.com and
    // this API on api.icecreambat.com. Share the session cookie
    // across the subdomains, so a full page load carries it too.
    advanced: {
      crossSubDomainCookies: {
        enabled: env.ENVIRONMENT === "production",
        domain: ".icecreambat.com",
      },
    },
    // Bearer tokens serve clients that do not support cookies (mobile apps, scripts).
    // Cookies stay the default for browsers.
    plugins: [
      admin({ ac, roles, defaultRole: "user", adminRoles: ["admin"] }),
      bearer(),
      // The Expo plugin lets the mobile app in apps/xp authenticate.
      // It checks the expo-origin header when React Native sends no Origin.
      expo(),
      // OpenAPI docs are enabled only outside production.
      ...(env.ENVIRONMENT === "production" ? [] : [openAPI()]),
    ],
  });
}
