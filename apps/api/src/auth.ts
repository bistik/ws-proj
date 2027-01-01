import { expo } from "@better-auth/expo";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin, bearer, captcha, openAPI } from "better-auth/plugins";
import { drizzle } from "drizzle-orm/d1";
import { ac, roles } from "@ws-proj/auth-permissions";
import type { Bindings } from "./bindings";
import * as schema from "./db/schema";
import { sendEmail } from "./email";
import { parseTrustedOrigins } from "./utils/origins";

// Request-scoped email delivery state. The auth route reads it after sign-up.
export type EmailState = { failed: boolean };

// Auth path options. The mobile path omits the Turnstile captcha.
export type AuthOptions = {
  basePath?: string;
  captcha?: boolean;
};

// Build a Better Auth instance for a request. Use the configured URL.
// If it is absent, use the request origin.
export function buildAuth(
  env: Bindings,
  url: string,
  emailState?: EmailState,
  options: AuthOptions = {},
) {
  const baseURL = env.BETTER_AUTH_URL ?? new URL(url).origin;
  return createAuth(env, baseURL, emailState, options);
}

/**
 * Creates a Better Auth instance.
 * Call it per request because Workers bindings are only available at runtime.
 */
export function createAuth(
  env: Bindings,
  baseURL: string,
  emailState?: EmailState,
  options: AuthOptions = {},
) {
  const db = drizzle(env.DB, { schema });
  const captchaEnabled = options.captcha !== false;

  // Add Google only when both credentials are present. Keep its callback
  // on /api/auth for both auth paths, because the Google console registers
  // only that redirect URI.
  const socialProviders =
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? {
          google: {
            clientId: env.GOOGLE_CLIENT_ID,
            clientSecret: env.GOOGLE_CLIENT_SECRET,
            redirectURI: new URL(
              "/api/auth/callback/google",
              baseURL,
            ).toString(),
          },
        }
      : {};

  return betterAuth({
    baseURL,
    basePath: options.basePath ?? "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: parseTrustedOrigins(env),
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema,
    }),
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      async sendResetPassword({ user, url }) {
        await sendEmail(env, {
          to: user.email,
          subject: "Reset your password",
          text: `Reset your password by opening this link: ${url}`,
          html: `<p>Reset your password by opening this link:</p><p><a href="${url}">${url}</a></p>`,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      expiresIn: 3600,
      async sendVerificationEmail({ user, url }) {
        try {
          await sendEmail(env, {
            to: user.email,
            subject: "Verify your email address",
            text: `Verify your email address: ${url}`,
            html: `<p>Verify your email address by opening this link:</p><p><a href="${url}">${url}</a></p>`,
          });
        } catch (error) {
          console.error("Failed to send verification email:", error);
          if (emailState) {
            emailState.failed = true;
          }
          throw error;
        }
      },
    },
    rateLimit: {
      // Local E2E tests create many users from one address.
      enabled: env.ENVIRONMENT !== "development",
      window: 10,
      max: 100000,
      customRules: {
        // Apply each limit only when a client IP header is present.
        "/sign-up/email": (request) =>
          request.headers.has("x-forwarded-for") ||
          request.headers.has("cf-connecting-ip")
            ? { window: 10, max: 3 }
            : false,
        "/sign-in/email": (request) =>
          request.headers.has("x-forwarded-for") ||
          request.headers.has("cf-connecting-ip")
            ? { window: 10, max: 3 }
            : false,
        "/request-password-reset": (request) =>
          request.headers.has("x-forwarded-for") ||
          request.headers.has("cf-connecting-ip")
            ? { window: 10, max: 3 }
            : false,
      },
    },
    socialProviders,
    // In production the admin app runs on admin.icecreambat.com and
    // this API on api.icecreambat.com. Share the session cookie
    // across the subdomains, so a full page load carries it too.
    advanced: {
      ipAddress: {
        ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for"],
      },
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
      // Protect web sign-up and password reset requests with Turnstile.
      // The test secret returns hostname example.com, so allow it outside production.
      ...(captchaEnabled && env.TURNSTILE_SECRET_KEY
        ? [
            captcha({
              provider: "cloudflare-turnstile",
              secretKey: env.TURNSTILE_SECRET_KEY,
              endpoints: ["/sign-up/email", "/request-password-reset"],
              allowedHostnames:
                env.ENVIRONMENT === "production"
                  ? ["admin.icecreambat.com", "xp.icecreambat.com"]
                  : [
                      "admin.icecreambat.com",
                      "xp.icecreambat.com",
                      "localhost",
                      "example.com",
                    ],
            }),
          ]
        : []),
      // OpenAPI docs are enabled only outside production.
      ...(env.ENVIRONMENT === "production" ? [] : [openAPI()]),
    ],
  });
}
