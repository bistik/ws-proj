import { expect, test } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'

import { TURNSTILE_TEST_TOKEN } from '../captcha'
import { ADMIN_URL, API_URL } from '../urls'

const PASSWORD = 'password123'

// Creates an unverified account through the API.
async function createUnverifiedUser(
  request: APIRequestContext,
  name: string,
): Promise<string> {
  const email = `e2e-${crypto.randomUUID()}@example.com`
  const res = await request.post(`${API_URL}/api/auth/sign-up/email`, {
    headers: {
      Origin: ADMIN_URL,
      'x-captcha-response': TURNSTILE_TEST_TOKEN,
    },
    data: { name, email, password: PASSWORD },
  })
  expect(res.status()).toBe(200)
  return email
}

test('asks a new user to verify the email address after sign-up', async ({
  page,
}) => {
  const email = `e2e-${crypto.randomUUID()}@example.com`
  await page.goto('/signup')
  await page.getByLabel('Name').fill('Verify Message User')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: /^sign up$/i }).click()

  await expect(page.getByText(/administrator/i).first()).toBeVisible()
  await expect(page.getByText(/verif/i).first()).toBeVisible()
  await expect(page).not.toHaveURL(/\/dashboard$/)
})

test('blocks an unverified account from signing in and opening the dashboard', async ({
  page,
  request,
}) => {
  const email = await createUnverifiedUser(request, 'E2E Unverified')
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: /^sign in$/i }).click()

  await expect(
    page.getByText(/not verified|verify your email|verification/i).first(),
  ).toBeVisible()
  await expect(page).not.toHaveURL(/\/dashboard$/)

  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/login\?redirect=%2Fdashboard$/)
})

test('shows an error and a resend action for an invalid verification link', async ({
  page,
}) => {
  const callback = `${ADMIN_URL}/verify-email`
  await page.goto(
    `${API_URL}/api/auth/verify-email?token=invalid-token&callbackURL=${encodeURIComponent(callback)}`,
  )

  await expect(page).toHaveURL(/\/verify-email\?error=/)
  await expect(
    page
      .getByText(/invalid|expired|verification failed|could not verify/i)
      .filter({ visible: true })
      .first(),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: /resend verification email/i }),
  ).toBeVisible()
  await expect(page.getByText(/sign up again/i)).toHaveCount(0)
})

test('resends a verification email from the error page', async ({
  page,
  request,
}) => {
  const email = `e2e-${crypto.randomUUID()}@example.com`
  const res = await request.post(`${API_URL}/api/auth/sign-up/email`, {
    headers: {
      Origin: ADMIN_URL,
      'x-captcha-response': TURNSTILE_TEST_TOKEN,
    },
    data: { name: 'E2E Resend', email, password: PASSWORD },
  })
  expect(res.status()).toBe(200)

  const callback = `${ADMIN_URL}/verify-email`
  await page.goto(
    `${API_URL}/api/auth/verify-email?token=invalid-token&callbackURL=${encodeURIComponent(callback)}`,
  )
  await page.getByLabel('Email').fill(email)
  const responsePromise = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/auth/send-verification-email') &&
      response.request().method() === 'POST',
  )
  await page.getByRole('button', { name: /resend verification email/i }).click()
  const response = await responsePromise

  expect(response.status()).toBe(200)
  await expect(page.getByText(/new verification email was sent/i)).toBeVisible()
})

test('removes admin panel wording from the verification success page', async ({
  page,
}) => {
  await page.goto('/verify-email')

  await expect(page.getByText('Email verified')).toBeVisible()
  await expect(page.getByText(/admin panel/i)).toHaveCount(0)
})

test('explains role assignment and verified email access after sign-up', async ({
  page,
}) => {
  const email = `e2e-${crypto.randomUUID()}@example.com`
  await page.goto('/signup')
  await page.getByLabel('Name').fill('Verify Role Message User')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: /^sign up$/i }).click()

  const message = page.getByText(/your account was created/i).first()
  await expect(message).toBeVisible()
  await expect(message).toContainText(/administrator/i)
  await expect(message).toContainText(/teacher/i)
  await expect(message).toContainText(/verified/i)
  await expect(page).not.toHaveURL(/\/dashboard$/)
})
