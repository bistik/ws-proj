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
5. Set `OPENCODE_API_KEY` in `.dev.vars` for the remix question endpoint.
   The OpenCode Go defaults are model `mimo-v2.6-flash` and base URL
   `https://opencode.ai/inference/go/openai/v1`.
   Set `OPENCODE_MODEL` or `OPENCODE_BASE_URL` in `.dev.vars` to override them.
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

Better Auth serves all endpoints under `/api/auth`. The mobile app also uses
`/api/xp-auth` for email sign-up and sign-in without the Turnstile captcha.
Google sign-in keeps the `/api/auth/callback/google` redirect URI on both
paths. Main endpoints:

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/auth/sign-up/email` | Create an account and send one verification email |
| POST | `/api/auth/sign-in/email` | Sign in with a verified email and password |
| GET | `/api/auth/verify-email` | Verify an email from the link token, then redirect |
| POST | `/api/auth/send-verification-email` | Send a new verification email |
| POST | `/api/auth/request-password-reset` | Send a password reset email |
| GET | `/api/auth/reset-password/:token` | Redirect to the reset page with the token |
| POST | `/api/auth/reset-password` | Set a new password with a reset token |
| POST | `/api/auth/sign-in/social` | Start Google sign-in. Body: `{"provider":"google"}` |
| GET | `/api/auth/get-session` | Read the current session |
| POST | `/api/auth/sign-out` | End the session |

## Email verification

Sign-up sends one verification email to the new user. The link uses the
configured API URL and the admin `/verify-email` page as the callback URL.
An email/password sign-in fails until the user opens a valid link.
The API checks that the callback URL is a trusted origin, so no open redirect
is allowed. Google accounts keep their verified email from the provider.
A failed sign-up email removes the new account so the user can retry.
The `/verify-email` page can request a new link when a link expires.
Migration `0024` marks existing credential users as verified.

The API sends verification and password reset emails through the Cloudflare
Email Sending binding `EMAIL`. `EMAIL_FROM` sets the sender address. Both are
in `wrangler.jsonc`. In production, `EMAIL_FROM` must be in
`allowed_sender_addresses`. Local development can set `MAILPIT_URL` to send to
a Mailpit HTTP API instead. The API logs delivery failures and returns a safe
error to the client. Reset links use the Better Auth default expiry of one hour
and point to the admin `/reset-password` page.

## Roles and permissions

New users get the `user` role. The `teacher` role can author content and read submissions. The `admin` role has all admin-plugin and custom permissions. The permissions live in `packages/auth-permissions/src/index.ts`.

To create the first admin after sign-up, update the role in the database:

```txt
wrangler d1 execute ws_prod --local --command "UPDATE user SET role = 'admin' WHERE email = 'admin@example.com'"
```

Use `--remote` for production. You can also create the first admin with `npx auth@latest create-admin`.

Future tests that promote a user to `admin` or `teacher` can use the same SQL update through `env.DB`:

```txt
await env.DB.prepare("UPDATE user SET role = ? WHERE id = ?").bind("admin", userId).run();
```

## OpenAPI docs (local only)

The OpenAPI plugin is enabled when `ENVIRONMENT` is not `production`.
Local dev sets `ENVIRONMENT=development` in `.dev.vars`, so the docs are available locally. They are not deployed to production.

Start the dev server, then open:

<http://localhost:8787/api/auth/reference>

This page uses Scalar. It lists all auth endpoints, and you can test them from the page.

## Question remix

The endpoint `POST /api/v1/worksheets/{worksheetId}/questions/{id}/remix` generates one new question.
It uses the OpenAI-compatible Chat Completions API of OpenCode Go.

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENCODE_API_KEY` | none | OpenCode Go API key. Set it as a secret. |
| `OPENCODE_MODEL` | `mimo-v2.6-flash` | Model ID. |
| `OPENCODE_BASE_URL` | `https://opencode.ai/inference/go/openai/v1` | Chat Completions base URL. |

The call sends `User-Agent: ws-proj-api/1.0` and a stable `x-opencode-session` header per source question.
It uses a 30-second timeout and no SDK retries.
The endpoint expects JSON, strips a markdown code fence when present, and validates the output with strict zod schemas.
It retries once when the output is invalid.
Each attempt writes one row to `llm_call`.

## Production

Set the secrets before you deploy:

```txt
pnpm exec wrangler secret put BETTER_AUTH_SECRET
pnpm exec wrangler secret put GOOGLE_CLIENT_ID
pnpm exec wrangler secret put GOOGLE_CLIENT_SECRET
pnpm exec wrangler secret put OPENCODE_API_KEY
pnpm exec wrangler secret put TURNSTILE_SECRET_KEY
```

`TURNSTILE_SECRET_KEY` is the Cloudflare Turnstile secret key for the sign-up
and password reset captcha. Local dev and E2E use the always-pass test secret
key `1x0000000000000000000000000000000AA`. Production uses the real secret key
for `admin.icecreambat.com`. Without this binding, captcha is off.
The captcha plugin protects `/api/auth/sign-up/email` and
`/api/auth/request-password-reset` on the web auth path.
The native `/api/xp-auth` path does not use Turnstile.

`OPENCODE_MODEL` and `OPENCODE_BASE_URL` are variables in `wrangler.jsonc`.
Their defaults are `mimo-v2.6-flash` and `https://opencode.ai/inference/go/openai/v1`.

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
