import { expect, test } from '@playwright/test'

import { installFakeTurnstile } from '../fake-turnstile'
import { ADMIN_URL } from '../urls'

test('links from the sign-in page to the forgot-password page', async ({
  page,
}) => {
  await page.goto('/login')

  const link = page.getByRole('link', { name: /forgot password/i })
  await expect(link).toBeVisible()
  await link.click()

  await expect(page).toHaveURL(/\/forgot-password$/)
  await expect(page.getByLabel('Email')).toBeVisible()
})

test('requests a password reset and shows the success message', async ({
  page,
}) => {
  await installFakeTurnstile(page)
  const email = `e2e-${crypto.randomUUID()}@example.com`
  await page.goto('/forgot-password')
  const emailInput = page.getByLabel('Email')
  await expect(emailInput).toBeVisible()
  await emailInput.fill(email)
  await expect(page.locator('iframe[data-turnstile-test]')).toBeVisible()
  const submitButton = page.getByRole('button', { name: /send|reset/i })
  await expect(submitButton).toBeVisible()

  const responsePromise = page.waitForResponse(
    (res) =>
      res.url().endsWith('/api/auth/request-password-reset') &&
      res.request().method() === 'POST',
  )
  await submitButton.click()
  const response = await responsePromise

  expect(response.status()).toBe(200)
  expect(response.request().headers()['x-captcha-response']).toMatch(
    /^fake-turnstile-token-/,
  )
  expect(response.request().postDataJSON()).toMatchObject({
    email,
    redirectTo: `${ADMIN_URL}/reset-password`,
  })
  await expect(
    page
      .getByText(
        /check your (email|inbox)|if .*account.*exists|reset link.*sent|sent.*reset link/i,
      )
      .first(),
  ).toBeVisible()
})

test('shows an error and resets the widget after a rejected reset request', async ({
  page,
}) => {
  await installFakeTurnstile(page)
  await page.route('**/api/auth/request-password-reset', async (route) => {
    const headers = { ...route.request().headers() }
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === 'x-captcha-response') {
        delete headers[key]
      }
    }
    await route.continue({ headers })
  })
  const email = `e2e-${crypto.randomUUID()}@example.com`
  await page.goto('/forgot-password')
  await page.getByLabel('Email').fill(email)
  await expect(page.locator('iframe[data-turnstile-test]')).toBeVisible()
  await page.getByRole('button', { name: /send reset link/i }).click()

  await expect(
    page.getByText(/captcha|verification|verify|try again|failed/i).first(),
  ).toBeVisible()
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const state = (
          window as unknown as {
            __turnstileTest?: { renders: number; resets: number }
          }
        ).__turnstileTest
        return state ? state.resets > 0 || state.renders > 1 : false
      }),
    )
    .toBe(true)
})

test('shows an error when the reset passwords do not match', async ({
  page,
}) => {
  await page.goto('/reset-password?token=some-token')
  const newPasswordInput = page.getByLabel('New password', { exact: true })
  const confirmPasswordInput = page.getByLabel('Confirm password', {
    exact: true,
  })
  await expect(newPasswordInput).toBeVisible()
  await expect(confirmPasswordInput).toBeVisible()
  await newPasswordInput.fill('new-password123')
  await confirmPasswordInput.fill('different-password123')
  const submitButton = page.getByRole('button', {
    name: /reset|save|change password/i,
  })
  await expect(submitButton).toBeVisible()

  await submitButton.click()

  await expect(
    page.getByText(/do not match|don't match|mismatch|must match/i).first(),
  ).toBeVisible()
})

test('shows an error for an invalid reset token', async ({ page }) => {
  await page.goto('/reset-password?token=invalid-token')
  const newPasswordInput = page.getByLabel('New password', { exact: true })
  const confirmPasswordInput = page.getByLabel('Confirm password', {
    exact: true,
  })
  await expect(newPasswordInput).toBeVisible()
  await expect(confirmPasswordInput).toBeVisible()
  await newPasswordInput.fill('new-password123')
  await confirmPasswordInput.fill('new-password123')
  const submitButton = page.getByRole('button', {
    name: /reset|save|change password/i,
  })
  await expect(submitButton).toBeVisible()

  const responsePromise = page.waitForResponse(
    (res) =>
      res.url().endsWith('/api/auth/reset-password') &&
      res.request().method() === 'POST',
  )
  await submitButton.click()
  const response = await responsePromise

  expect(response.ok()).toBe(false)
  await expect(
    page.getByText(/invalid|expired|reset failed|could not reset/i).first(),
  ).toBeVisible()
})

test('shows an error for an expired reset link', async ({ page }) => {
  await page.goto('/reset-password?error=INVALID_TOKEN')

  await expect(
    page
      .getByText(/invalid|expired/i)
      .filter({ visible: true })
      .first(),
  ).toBeVisible()
  await expect(page.getByLabel('New password')).toHaveCount(0)
  await expect(
    page.getByRole('link', { name: /request a new reset link/i }),
  ).toBeVisible()
})

test('sends the user to login with a success message after a password reset', async ({
  page,
}) => {
  await page.route('**/api/auth/reset-password*', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue()
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ status: true }),
    })
  })

  await page.goto('/reset-password?token=valid-token')
  const newPasswordInput = page.getByLabel('New password', { exact: true })
  const confirmPasswordInput = page.getByLabel('Confirm password', {
    exact: true,
  })
  await expect(newPasswordInput).toBeVisible()
  await expect(confirmPasswordInput).toBeVisible()
  await newPasswordInput.fill('new-password123')
  await confirmPasswordInput.fill('new-password123')
  const submitButton = page.getByRole('button', {
    name: /reset|save|change password/i,
  })
  await expect(submitButton).toBeVisible()
  await submitButton.click()

  await expect(page).toHaveURL(/\/login(\?.*)?$/)
  await expect(
    page.getByText(/password.*(reset|updated|changed)|new password/i).first(),
  ).toBeVisible()
})
