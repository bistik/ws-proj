# XP — Worksheet learners app

Mobile and web app for the worksheet project. Learners use it to view
worksheets and submit their answers.

Runs on Expo with Expo Router. Targets Android, iOS, and the web.

## Local development

Requirements: Node.js and pnpm.

1. Install the dependencies from the repository root:

   ```txt
   pnpm install
   ```

2. Set the API base URL in `apps/xp/.env`:

   ```txt
   EXPO_PUBLIC_API_URL=http://localhost:8787
   ```

   On an Android emulator, use `http://10.0.2.2:8787`. On a physical
   device, use the LAN address of the host machine.

   For web sign-up, set the Turnstile site key in `apps/xp/.env`:

   ```txt
   EXPO_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA
   ```

   For a physical device, start the API with LAN access from the
   repository root:

   ```txt
   pnpm --filter api exec wrangler dev --ip 0.0.0.0
   ```

   Or run it from `apps/api`:

   ```txt
   pnpm exec wrangler dev --ip 0.0.0.0
   ```

   The default `pnpm dev` command listens on localhost only. Use
   `--ip 0.0.0.0` only on a trusted network.

3. Add the Expo web origin to `BETTER_AUTH_TRUSTED_ORIGINS` in
   `apps/api/.dev.vars`. Expo web uses port `8081` by default:

   ```txt
   BETTER_AUTH_TRUSTED_ORIGINS=http://localhost:3000,xp://,exp://**,http://localhost:8081
   ```

4. Start the dev server from `apps/xp`:

   ```txt
   pnpm start
   ```

Press `a` for Android, `i` for iOS, and `w` for the web.

## Useful commands

Run these from `apps/xp`:

| Command | Purpose |
| --- | --- |
| `pnpm start` | Start the Expo dev server |
| `pnpm android` | Start the app on an Android emulator |
| `pnpm ios` | Start the app on an iOS simulator |
| `pnpm web` | Start the app in a web browser |
| `pnpm lint` | Lint the app |
| `pnpm exec tsc --noEmit` | Typecheck the app |
