import { defineConfig, devices } from '@playwright/test'

import { ADMIN_URL, API_URL } from './src/tests/urls'

export default defineConfig({
  testDir: './src/tests/e2e',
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
      // The API owns the auth sessions. Apply the local D1 migrations,
      // then start the dev server.
      command: 'pnpm db:migrate:local && pnpm dev',
      cwd: '../api',
      url: `${API_URL}/`,
      timeout: 120_000,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'pnpm dev',
      url: ADMIN_URL,
      timeout: 120_000,
      reuseExistingServer: !process.env.CI,
    },
  ],
})
