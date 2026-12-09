import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { waitForHydration } from '../hydration'
import { API_URL } from '../urls'

// The avatar in the navbar is the trigger button of the user menu.
// The trigger needs hydration, so the wait comes before the click.
async function openUserMenu(page: Page) {
  const trigger = page.getByRole('banner').getByRole('button')
  await waitForHydration(page, trigger)
  await trigger.click()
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

  // The menu content is portaled, so scope to the open menu and not
  // to the banner or to the dashboard heading.
  const menu = page.getByRole('menu')
  await expect(menu.getByText('Menu User')).toBeVisible()
  await expect(menu.getByText(email)).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: /logout/i })).toBeVisible()
})

test('signs the user out from the navbar menu', async ({ context, page }) => {
  await signUp(context, 'Logout User')

  await page.goto('/dashboard')
  await openUserMenu(page)
  await page.getByRole('menuitem', { name: /logout/i }).click()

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
  await page.getByRole('menuitem', { name: /logout/i }).click()
  await expect(page).toHaveURL(/\/login$/)

  await page.goto('/dashboard')

  // The gate keeps the target page in the redirect query parameter.
  await expect(page).toHaveURL(/\/login\?redirect=%2Fdashboard$/)
})
