# ws-proj

Monorepo for the worksheet project. Uses pnpm workspaces.

| App | Path | Stack |
| --- | --- | --- |
| API | `apps/api` | Hono on Cloudflare Workers, D1 (Drizzle ORM), Better Auth |
| Admin | `apps/admin` | TanStack Start (React), Tailwind CSS |
| Shared packages | `packages/*` | Empty for now |

## Requirements

- Node.js
- pnpm (the pinned version installs automatically through `packageManager` in `package.json`)

## Install

```txt
pnpm install
```

## Run locally

1. Set up the API secrets:

   ```txt
   cp apps/api/.dev.vars.example apps/api/.dev.vars
   ```

   Set `BETTER_AUTH_SECRET` in `.dev.vars`. Generate a value with `openssl rand -base64 32`.
   Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` if you need Google sign-in.

2. Create the database tables:

   ```txt
   pnpm --filter api db:migrate:local
   ```

3. Start the API:

   ```txt
   pnpm --filter api dev
   ```

   The API runs at <http://localhost:8787>.

4. Start the admin frontend in a second terminal:

   ```txt
   pnpm --filter admin dev
   ```

   The frontend runs at <http://localhost:3000>.

## Useful commands

| Command | Purpose |
| --- | --- |
| `pnpm install` | Install all dependencies from the root |
| `pnpm --filter <app> dev` | Start the dev server of one app |
| `pnpm --filter <app> build` | Build one app |
| `pnpm --filter <app> deploy` | Deploy one app to Cloudflare Workers |

Read `apps/api/README.md` and `apps/admin/README.md` for app-specific details.
