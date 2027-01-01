export type Bindings = {
  DB: D1Database;

  // Public static bucket for badge images.
  STATIC_BUCKET: R2Bucket;

  // Base URL for public badge image URLs. No trailing slash.
  PUBLIC_BADGE_IMAGE_BASE_URL: string;

  // Secret that signs session tokens. Set it with `wrangler secret put`.
  BETTER_AUTH_SECRET: string;

  // Optional. Public URL of this API. Example: https://api.example.com
  // When it is not set, the request origin is used.
  BETTER_AUTH_URL?: string;

  // Optional. Comma-separated list of frontend origins that may call this API.
  // Example: http://localhost:3000,https://app.example.com
  BETTER_AUTH_TRUSTED_ORIGINS?: string;

  // Optional. Google OAuth credentials.
  // Console: https://console.cloud.google.com/apis/credentials
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;

  // Optional. Cloudflare Turnstile secret key for sign-up captcha.
  // When it is absent, sign-up captcha is not enabled (local tests).
  TURNSTILE_SECRET_KEY?: string;

  // OpenCode Go settings for question remixing.
  OPENCODE_API_KEY: string;
  // Optional. Defaults are in src/utils/remix-question.ts.
  OPENCODE_MODEL?: string;
  OPENCODE_BASE_URL?: string;

  // Set to "production" in wrangler.jsonc for the deployed worker.
  // Local dev overrides this to "development" in .dev.vars.
  ENVIRONMENT?: string;

  // Cloudflare Email Sending binding.
  EMAIL: SendEmail;

  // Sender address for verification emails.
  EMAIL_FROM: string;

  // Optional local Mailpit HTTP API base URL.
  // Set it in .dev.vars. Do not set it in production.
  MAILPIT_URL?: string;
};
