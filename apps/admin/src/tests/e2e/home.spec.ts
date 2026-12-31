import { expect, test } from '@playwright/test'

import { signUp } from '../sign-up'

test('shows the welcome message and the links on / when signed out', async ({
  page,
}) => {
  await page.goto('/')

  await expect(page.getByText(/welcome/i)).toBeVisible()
  await expect(
    page.getByRole('link', { name: /^log in$/i }),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: /^sign up$/i }),
  ).toBeVisible()
})

test('navigates to /login from the log-in link', async ({ page }) => {
  await page.goto('/')

  await page.getByRole('link', { name: /^log in$/i }).click()

  await expect(page).toHaveURL(/\/login$/)
})

test('navigates to /signup from the sign-up link and shows the form', async ({
  page,
}) => {
  await page.goto('/')

  await page.getByRole('link', { name: /^sign up$/i }).click()

  await expect(page).toHaveURL(/\/signup$/)
  await expect(page.getByLabel('Name')).toBeVisible()
  await expect(page.getByLabel('Email')).toBeVisible()
  await expect(page.getByLabel('Password')).toBeVisible()
})

test('redirects a signed-in user from / to /dashboard', async ({
  context,
  page,
}) => {
  await signUp(context, 'E2E Home')

  await page.goto('/')

  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByText('Welcome back, E2E Home')).toBeVisible()
})
