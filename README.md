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
   `TURNSTILE_SECRET_KEY` defaults to the Cloudflare test secret key. The admin
   app uses the matching test site key in local dev and E2E. Production sets
   the real Turnstile secret key on the API, `VITE_TURNSTILE_SITE_KEY` for
   the admin build, and `EXPO_PUBLIC_TURNSTILE_SITE_KEY` for the xp web build.

   Set the local badge image URL to the machine's LAN IP in `.dev.vars`:

   ```txt
   PUBLIC_BADGE_IMAGE_BASE_URL=http://<LAN-IP>:8787/api/dev/static
   ```

   Admin at `http://localhost:3000` can load the images. An XP phone on the same
   Wi-Fi can load them when the API listens on the LAN interface. The default
   `pnpm --filter api dev` command listens on localhost only. For LAN access, start
   the API with this command from the repository root:

   ```txt
   pnpm --filter api exec wrangler dev --ip 0.0.0.0
   ```

   Use `--ip 0.0.0.0` only on a trusted network.
   Use `http://`, not `localhost` or a protocol-relative URL. Keep the `/api/dev/static` path.
   Without this value, local badge images return 404. Upload badge images again after you change this value.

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

## Tests

Run the tests from the repository root.

| App | Command | Notes |
| --- | --- | --- |
| API | `pnpm --filter api test` | Runs Vitest one time. Use `pnpm --filter api test:watch` for watch mode. |
| XP | `pnpm --filter xp test` | Runs Jest one time. Use `pnpm --filter xp test:watch` for watch mode. |
| Admin | `pnpm --filter admin test` | Runs Playwright e2e tests. Starts isolated API and admin servers automatically. |

Playwright starts the API on port `8788` and the admin app on port `3100`.
The API keeps E2E storage in `apps/api/.wrangler/e2e-state`.
Each run resets that directory, so E2E tests never change your development
database. You can keep your dev servers running on ports `8787` and `3000`.

Before the first Playwright run, install the Chromium browser:

```txt
pnpm --filter admin exec playwright install chromium
```

## Useful commands

| Command | Purpose |
| --- | --- |
| `pnpm install` | Install all dependencies from the root |
| `pnpm --filter <app> dev` | Start the dev server of one app |
| `pnpm --filter <app> build` | Build one app |
| `pnpm --filter <app> deploy` | Deploy one app to Cloudflare Workers |

## OpenCode skills

The directory `.opencode/skills/` contains skills for issue-driven TDD work:

| Skill | Purpose |
| --- | --- |
| `icb-tdd-red` | Analyze a GitHub issue, create a branch, write failing tests |
| `icb-tdd-green` | Make the failing tests pass, commit, push, open a pull request |
| `icb-rev-amber` | Review a pull request, check `AGENTS.md`, comment, approve |

### Account configuration

The skills use these accounts before they act:

- `commitAccount`: the author of each git commit.
- `pullRequestAccount`: the GitHub account for all pull request work.
- `commentAccount`: the GitHub account for comments and pull request approvals.

Create `.opencode/skills/config.json` to set them:

```json
{
  "commitAccount": "<account>",
  "pullRequestAccount": "<account>",
  "commentAccount": "<account>"
}
```

All keys are optional:

- Without `commitAccount`, the skills use the repository git identity.
- Without `pullRequestAccount`, the skills use the active `gh` account.
- Without `commentAccount`, the skills use the active `gh` account or the
  pull request account.

The file is local configuration. `.gitignore` excludes it from the repository.

Read `apps/api/README.md` and `apps/admin/README.md` for app-specific details.
