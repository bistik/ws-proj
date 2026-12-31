import { defineConfig, devices } from '@playwright/test'

import { ADMIN_URL, API_URL } from './src/tests/urls'

export default defineConfig({
  testDir: './src/tests/e2e',
  // Badge tests serialize on one shared badge catalog, so allow room for
  // the wait in the reset fixture.
  timeout: 180_000,
  use: {
    baseURL: ADMIN_URL,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      // The API owns the auth sessions. Reset the isolated E2E D1 state,
      // apply migrations there, then start the dev server.
      command: 'pnpm e2e:prepare && pnpm dev:e2e',
      cwd: '../api',
      url: `${API_URL}/`,
      timeout: 120_000,
      reuseExistingServer: false,
    },
    {
      command: 'pnpm dev:e2e',
      url: ADMIN_URL,
      timeout: 120_000,
      reuseExistingServer: false,
      env: { VITE_API_URL: API_URL },
    },
  ],
})
