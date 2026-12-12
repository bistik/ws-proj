# WS — Worksheet learners app

Mobile and web app for the worksheet project. Learners use it to view
worksheets and submit their answers.

Runs on Expo with Expo Router. Targets Android, iOS, and the web.

## Local development

Requirements: Node.js and pnpm.

1. Install the dependencies from the repository root:

   ```txt
   pnpm install
   ```

2. Start the dev server from `apps/ws`:

   ```txt
   pnpm start
   ```

Press `a` for Android, `i` for iOS, and `w` for the web.

## Useful commands

Run these from `apps/ws`:

| Command | Purpose |
| --- | --- |
| `pnpm start` | Start the Expo dev server |
| `pnpm android` | Start the app on an Android emulator |
| `pnpm ios` | Start the app on an iOS simulator |
| `pnpm web` | Start the app in a web browser |
| `pnpm exec tsc --noEmit` | Typecheck the app |

Linting is not set up yet. See #110.
