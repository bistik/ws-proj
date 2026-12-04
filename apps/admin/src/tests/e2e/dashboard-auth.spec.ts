import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'

import { ADMIN_URL, API_URL } from '../urls'

// Marks the page from Playwright. A full page reload clears it.
declare global {
  interface Window {
    __e2eMark?: boolean
  }
}

// Signs up through the API. The context stores the session cookie.
async function signUp(context: BrowserContext, name: string) {
  // Unique per run. Keeps the test independent of stored users.
  const email = `e2e-${crypto.randomUUID()}@example.com`
  const res = await context.request.post(`${API_URL}/api/auth/sign-up/email`, {
    headers: { Origin: ADMIN_URL },
    data: { name, email, password: 'password123' },
  })
  expect(res.status()).toBe(200)
}

// TanStack Router patches history.pushState. This call moves the
// router without a full page load, so the gate runs in the browser.
async function clientNavigate(page: Page, path: string) {
  await page.evaluate(() => {
    window.__e2eMark = true
  })
  await page.evaluate((to) => {
    history.pushState(null, '', to)
  }, path)
}

test('redirects /dashboard to /login without a session', async ({ page }) => {
  await page.goto('/dashboard')

  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('heading', { name: 'Login' })).toBeVisible()
})

test('serves the /login placeholder page', async ({ page }) => {
  await page.goto('/login')

  await expect(page.getByRole('heading', { name: 'Login' })).toBeVisible()
})

test('greets the signed-in user by name on /dashboard', async ({
  context,
  page,
}) => {
  await signUp(context, 'E2E User')

  await page.goto('/dashboard')

  await expect(page.getByText('Welcome back, E2E User')).toBeVisible()
})

test('redirects a client-side navigation without a session', async ({
  page,
}) => {
  await page.goto('/login')

  await clientNavigate(page, '/dashboard')

  await expect(page).toHaveURL(/\/login$/)
  expect(await page.evaluate(() => window.__e2eMark)).toBe(true)
})

test('greets the signed-in user after a client-side navigation', async ({
  context,
  page,
}) => {
  await signUp(context, 'E2E Client')

  await page.goto('/login')

  await clientNavigate(page, '/dashboard')

  await expect(page.getByText('Welcome back, E2E Client')).toBeVisible()
  expect(await page.evaluate(() => window.__e2eMark)).toBe(true)
})
