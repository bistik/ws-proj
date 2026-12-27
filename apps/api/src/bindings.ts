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

  // Large language model settings for question remixing.
  OPENAI_API_KEY: string;
  OPENAI_MODEL: string;

  // Set to "production" in wrangler.jsonc for the deployed worker.
  // Local dev overrides this to "development" in .dev.vars.
  ENVIRONMENT?: string;
};
