import { expect, test } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'

import { TURNSTILE_TEST_TOKEN } from '../captcha'
import { ADMIN_URL, API_URL } from '../urls'

const PASSWORD = 'password123'

// Creates an admin user through the API. The isolated request
// fixture keeps the session cookie away from the browser context.
async function createUser(request: APIRequestContext, name: string) {
  // Unique per run. Keeps the test independent of stored users.
  const email = `e2e-${crypto.randomUUID()}@example.com`
  const res = await request.post(`${API_URL}/api/auth/sign-up/email`, {
    headers: {
      Origin: ADMIN_URL,
      'x-captcha-response': TURNSTILE_TEST_TOKEN,
    },
    data: { name, email, password: PASSWORD },
  })
  expect(res.status()).toBe(200)
  const body = (await res.json()) as { user: { id: string } }
  const verifyRes = await request.post(`${API_URL}/api/dev/verify-user`, {
    headers: { Origin: ADMIN_URL },
    data: { userId: body.user.id },
  })
  expect(verifyRes.status()).toBe(204)
  const roleRes = await request.post(`${API_URL}/api/dev/set-user-role`, {
    headers: { Origin: ADMIN_URL },
    data: { userId: body.user.id, role: 'admin' },
  })
  expect(roleRes.status()).toBe(204)
  return email
}

// Fills the sign-in form and submits it.
async function submitSignIn(page: Page, email: string, password: string) {
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: /^sign in$/i }).click()
}

test('shows the email and password form on /login', async ({ page }) => {
  await page.goto('/login')

  await expect(page.getByLabel('Email')).toBeVisible()
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /^sign in$/i })).toBeVisible()
})

test('hides the password with the show password label by default', async ({
  page,
}) => {
  await page.goto('/login')

  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute(
    'type',
    'password',
  )
  await expect(
    page.getByRole('button', { name: 'Show password' }),
  ).toBeVisible()
})

test('shows the password after clicking the show password icon', async ({
  page,
}) => {
  await page.goto('/login')
  await page.getByLabel('Password', { exact: true }).fill('secret123')
  await page
    .getByRole('button', { name: 'Show password' })
    .click({ timeout: 5000 })

  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute(
    'type',
    'text',
  )
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue(
    'secret123',
  )
  await expect(
    page.getByRole('button', { name: 'Hide password' }),
  ).toBeVisible()
})

test('hides the password again after clicking the hide password icon', async ({
  page,
}) => {
  await page.goto('/login')
  await page
    .getByRole('button', { name: 'Show password' })
    .click({ timeout: 5000 })
  await page
    .getByRole('button', { name: 'Hide password' })
    .click({ timeout: 5000 })

  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute(
    'type',
    'password',
  )
  await expect(
    page.getByRole('button', { name: 'Show password' }),
  ).toBeVisible()
})

test('shows the Google sign-in button on /login', async ({ page }) => {
  await page.goto('/login')

  await expect(page.getByRole('button', { name: /google/i })).toBeVisible()
})

test('greets the user after a sign-in through the form', async ({
  page,
  request,
}) => {
  const email = await createUser(request, 'E2E Form')

  await page.goto('/login')
  await submitSignIn(page, email, PASSWORD)

  await expect(page.getByText('Welcome back, E2E Form')).toBeVisible()
  await expect(page).toHaveURL(/\/dashboard$/)
})

test('shows the auth error message for a wrong password', async ({
  page,
  request,
}) => {
  const email = await createUser(request, 'E2E Wrong')

  await page.goto('/login')
  await submitSignIn(page, email, 'wrong-password')

  await expect(page.getByText('Invalid email or password')).toBeVisible()
})

test('returns the user to the denied page after a sign-in', async ({
  page,
  request,
}) => {
  const email = await createUser(request, 'E2E Redirect')

  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/login\?redirect=%2Fdashboard$/)

  await submitSignIn(page, email, PASSWORD)

  await expect(page.getByText('Welcome back, E2E Redirect')).toBeVisible()
  await expect(page).toHaveURL(/\/dashboard$/)
})

test('ignores an unsafe redirect value after a sign-in', async ({
  page,
  request,
}) => {
  const email = await createUser(request, 'E2E Unsafe')

  await page.goto('/login?redirect=https%3A%2F%2Fevil.example.com')
  await submitSignIn(page, email, PASSWORD)

  await expect(page.getByText('Welcome back, E2E Unsafe')).toBeVisible()
  await expect(page).toHaveURL(/\/dashboard$/)
})
