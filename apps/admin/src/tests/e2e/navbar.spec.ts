import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { API_URL } from '../urls'

// The avatar in the navbar is the trigger button of the user menu.
async function openUserMenu(page: Page) {
  await page.getByRole('banner').getByRole('button').click()
}

// /dashboard is the only authenticated page today.
test('renders a navbar at the top of /dashboard', async ({ context, page }) => {
  await signUp(context, 'Navbar User')

  await page.goto('/dashboard')

  await expect(page.getByRole('banner')).toBeVisible()
})

test('opens the user menu from the navbar avatar', async ({
  context,
  page,
}) => {
  const email = await signUp(context, 'Menu User')

  await page.goto('/dashboard')
  await openUserMenu(page)

  // The dashboard heading also shows the name. Scope to the banner.
  const navbar = page.getByRole('banner')
  await expect(navbar.getByText('Menu User')).toBeVisible()
  await expect(navbar.getByText(email)).toBeVisible()
  await expect(navbar.getByRole('link', { name: /logout/i })).toBeVisible()
})

test('signs the user out from the navbar menu', async ({ context, page }) => {
  await signUp(context, 'Logout User')

  await page.goto('/dashboard')
  await openUserMenu(page)
  await page.getByRole('link', { name: /logout/i }).click()

  await expect(page).toHaveURL(/\/login$/)

  // Better Auth answers get-session with 200 and a null body when
  // no valid session exists. The logout must leave no session.
  const res = await context.request.get(`${API_URL}/api/auth/get-session`)
  expect(res.status()).toBe(200)
  expect(await res.json()).toBe(null)
})

test('redirects /dashboard to /login after logout', async ({
  context,
  page,
}) => {
  await signUp(context, 'Gone User')

  await page.goto('/dashboard')
  await openUserMenu(page)
  await page.getByRole('link', { name: /logout/i }).click()
  await expect(page).toHaveURL(/\/login$/)

  await page.goto('/dashboard')

  // The gate keeps the target page in the redirect query parameter.
  await expect(page).toHaveURL(/\/login\?redirect=%2Fdashboard$/)
})
