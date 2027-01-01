import { expect, test } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'

import { TURNSTILE_TEST_TOKEN } from '../captcha'
import { installFakeTurnstile } from '../fake-turnstile'
import { ADMIN_URL, API_URL } from '../urls'

const PASSWORD = 'password123'

// Creates an account through the API with the requested role.
async function createUser(
  request: APIRequestContext,
  name: string,
  role: 'user' | 'teacher' | 'admin' = 'user',
) {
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
  if (role !== 'user') {
    const roleRes = await request.post(`${API_URL}/api/dev/set-user-role`, {
      headers: { Origin: ADMIN_URL },
      data: { userId: body.user.id, role },
    })
    expect(roleRes.status()).toBe(204)
  }
  return email
}

// Fills the sign-up form fields.
async function fillSignUpForm(
  page: Page,
  name: string,
  email: string,
  password = PASSWORD,
) {
  const nameInput = page.getByLabel('Name')
  await expect(nameInput).toBeVisible()
  await nameInput.fill(name)
  const emailInput = page.getByLabel('Email')
  await expect(emailInput).toBeVisible()
  await emailInput.fill(email)
  const passwordInput = page.getByLabel('Password', { exact: true })
  await expect(passwordInput).toBeVisible()
  await passwordInput.fill(password)
}

// Submits the sign-up form.
async function submitSignUp(page: Page) {
  const button = page.getByRole('button', { name: /^sign up$/i })
  await expect(button).toBeVisible()
  await button.click()
}

test('links between the sign-in and sign-up pages', async ({ page }) => {
  await page.goto('/login')

  const signUpLink = page.getByRole('link', { name: /^sign up$/i })
  await expect(signUpLink).toBeVisible()
  await signUpLink.click()
  await expect(page).toHaveURL(/\/signup$/)

  const signInLink = page.getByRole('link', { name: /^sign in$/i })
  await expect(signInLink).toBeVisible()
  await signInLink.click()
  await expect(page).toHaveURL(/\/login$/)
})

test('creates a user account with role user from the sign-up form', async ({
  page,
}) => {
  const email = `e2e-${crypto.randomUUID()}@example.com`
  await page.goto('/signup')
  await fillSignUpForm(page, 'New User', email)

  const responsePromise = page.waitForResponse(
    (res) =>
      res.url().endsWith('/api/auth/sign-up/email') &&
      res.request().method() === 'POST',
  )
  await submitSignUp(page)
  const response = await responsePromise

  expect(response.status()).toBe(200)
  const body = (await response.json()) as { user: { role?: string } }
  expect(body.user.role).toBe('user')
  expect(response.request().postDataJSON()).not.toHaveProperty('role')
})

test('shows an error when the email already exists', async ({
  page,
  request,
}) => {
  const email = await createUser(request, 'Existing User')
  await page.goto('/signup')
  await fillSignUpForm(page, 'Duplicate User', email)
  await submitSignUp(page)

  await expect(
    page
      .getByText(
        /already exists|sign[- ]?up failed|failed to sign up|try again|could not create/i,
      )
      .first(),
  ).toBeVisible()
})

test('shows an error and resets the widget after a rejected sign-up', async ({
  page,
}) => {
  await installFakeTurnstile(page)
  await page.route('**/api/auth/sign-up/email', async (route) => {
    const headers = { ...route.request().headers() }
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === 'x-captcha-response') {
        delete headers[key]
      }
    }
    await route.continue({ headers })
  })
  const email = `e2e-${crypto.randomUUID()}@example.com`
  await page.goto('/signup')
  await fillSignUpForm(page, 'Captcha User', email)
  await expect(page.locator('iframe[data-turnstile-test]')).toBeVisible()
  await submitSignUp(page)

  await expect(
    page
      .getByText(/captcha|verification|verify|sign[- ]?up failed|try again/i)
      .first(),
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

test('shows the role message after sign-up and blocks the dashboard', async ({
  page,
}) => {
  const email = `e2e-${crypto.randomUUID()}@example.com`
  await page.goto('/signup')
  await fillSignUpForm(page, 'Role Message User', email)
  await submitSignUp(page)

  await expect(page.getByText(/administrator/i).first()).toBeVisible()
  await expect(page.getByText(/role/i).first()).toBeVisible()
  await expect(page).not.toHaveURL(/\/dashboard$/)

  const sessionRes = await page
    .context()
    .request.get(`${API_URL}/api/auth/get-session`)
  expect(sessionRes.status()).toBe(200)
  expect(await sessionRes.json()).toBe(null)

  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/login\?redirect=%2Fdashboard$/)
})

test('lets teacher and admin accounts sign in', async ({
  browser,
  request,
}) => {
  for (const role of ['teacher', 'admin'] as const) {
    const name = `E2E ${role}`
    const email = await createUser(request, name, role)
    const context = await browser.newContext()
    const page = await context.newPage()

    await page.goto(`${ADMIN_URL}/login`)
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await page.getByRole('button', { name: /^sign in$/i }).click()

    await expect(page.getByText(`Welcome back, ${name}`)).toBeVisible()
    await expect(page).toHaveURL(/\/dashboard$/)
    await context.close()
  }
})
