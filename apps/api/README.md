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
5. Set `OPENAI_API_KEY` in `.dev.vars` for the remix question endpoint.
   Set `OPENAI_MODEL` in `.dev.vars` when you need another model. The default is `gpt-4o-mini`.
6. Create the database tables:

   ```txt
   pnpm db:migrate:local
   ```

7. Start the dev server:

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

## OpenAPI docs (local only)

The OpenAPI plugin is enabled when `ENVIRONMENT` is not `production`.
Local dev sets `ENVIRONMENT=development` in `.dev.vars`, so the docs are available locally. They are not deployed to production.

Start the dev server, then open:

<http://localhost:8787/api/auth/reference>

This page uses Scalar. It lists all auth endpoints, and you can test them from the page.

## Production

Set the secrets before you deploy:

```txt
pnpm exec wrangler secret put BETTER_AUTH_SECRET
pnpm exec wrangler secret put GOOGLE_CLIENT_ID
pnpm exec wrangler secret put GOOGLE_CLIENT_SECRET
pnpm exec wrangler secret put OPENAI_API_KEY
```

`OPENAI_MODEL` is a variable in `wrangler.jsonc`. The default is `gpt-4o-mini`.

Set `BETTER_AUTH_URL` to the public URL of the API. Example: `https://api.example.com`.
Add this redirect URI in the Google console: `https://api.example.com/api/auth/callback/google`.

When the frontend runs on another domain, set `BETTER_AUTH_TRUSTED_ORIGINS`.
The production value lives in `wrangler.jsonc` (`vars`). Set the local value in `.dev.vars`.
Example: `http://localhost:3000,https://app.example.com`.

The API also sends CORS headers for these origins. The frontend can call the auth endpoints from the browser with credentials. In production, Better Auth sets the session cookie for `.icecreambat.com`. The admin app and this API run on different subdomains, and both must read the cookie.

## Useful commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Start the local dev server |
| `pnpm run deploy` | Deploy to Cloudflare Workers |
| `pnpm cf-typegen` | Generate types from the Worker configuration |

Note: always type `pnpm run deploy`. The command `pnpm deploy` (without `run`) is a built-in pnpm command. It does not run the deploy script.
