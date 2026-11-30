# Worksheet API

REST API for the worksheet app. Authors create worksheets. Students submit their answers.

Runs on Cloudflare Workers with Hono. Data is stored in Cloudflare D1 through Drizzle ORM. Better Auth handles sign-in with email/password and Google.

## Local development

Requirements: Node.js and pnpm.

1. Install the dependencies:

   ```txt
   pnpm install
   ```

2. Copy `.dev.vars.example` to `.dev.vars`.
3. Set `BETTER_AUTH_SECRET` in `.dev.vars`. Generate a value with `openssl rand -base64 32`.
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.dev.vars`.
   Create them at <https://console.cloud.google.com/apis/credentials>.
   Add this redirect URI in the Google console: `http://localhost:8787/api/auth/callback/google`.
5. Create the database tables:

   ```txt
   pnpm db:migrate:local
   ```

6. Start the dev server:

   ```txt
   pnpm dev
   ```

The API runs at <http://localhost:8787>.

## Database changes

1. Change the schema in `src/db/schema.ts`.
2. Run `pnpm db:generate`. This creates a SQL file in `drizzle/`.
3. Apply it: `pnpm db:migrate:local` (local) or `pnpm db:migrate:remote` (production).

## Authentication endpoints

Better Auth serves all endpoints under `/api/auth`. Main endpoints:

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/auth/sign-up/email` | Create an account with email and password |
| POST | `/api/auth/sign-in/email` | Sign in with email and password |
| POST | `/api/auth/sign-in/social` | Start Google sign-in. Body: `{"provider":"google"}` |
| GET | `/api/auth/get-session` | Read the current session |
| POST | `/api/auth/sign-out` | End the session |

## Production

Set the secrets before you deploy:

```txt
npx wrangler secret put BETTER_AUTH_SECRET
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
```

Set `BETTER_AUTH_URL` to the public URL of the API. Example: `https://api.example.com`.
Add this redirect URI in the Google console: `https://api.example.com/api/auth/callback/google`.

When the frontend runs on another domain, set `BETTER_AUTH_TRUSTED_ORIGINS`.
Example: `http://localhost:3000,https://app.example.com`.

## Useful commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Start the local dev server |
| `pnpm deploy` | Deploy to Cloudflare Workers |
| `pnpm cf-typegen` | Generate types from the Worker configuration |
