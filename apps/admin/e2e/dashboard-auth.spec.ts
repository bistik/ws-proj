import { expect, test } from '@playwright/test'

// API dev server. It owns the Better Auth sessions.
const API_URL = 'http://localhost:8787'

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
  const name = 'E2E User'
  // Unique per run. Keeps the test independent of stored users.
  const email = `e2e-${crypto.randomUUID()}@example.com`

  // Sign up through the API. The context stores the session cookie.
  const res = await context.request.post(`${API_URL}/api/auth/sign-up/email`, {
    headers: { Origin: 'http://localhost:3000' },
    data: { name, email, password: 'password123' },
  })
  expect(res.status()).toBe(200)

  await page.goto('/dashboard')

  await expect(page.getByText(`Welcome back, ${name}`)).toBeVisible()
})
