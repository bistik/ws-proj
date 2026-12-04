import { defineConfig, devices } from '@playwright/test'

const ADMIN_URL = 'http://localhost:3000'
const API_URL = 'http://localhost:8787'

export default defineConfig({
  testDir: './e2e',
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
