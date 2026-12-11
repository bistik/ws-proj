import { expect, test } from '@playwright/test'

import { signUp } from '../sign-up'

test('shows the Worksheets and Submissions links in the navbar', async ({
  context,
  page,
}) => {
  await signUp(context, 'Links User')

  await page.goto('/dashboard')

  const navbar = page.getByRole('banner')
  await expect(navbar.getByRole('link', { name: 'Worksheets' })).toBeVisible()
  await expect(navbar.getByRole('link', { name: 'Submissions' })).toBeVisible()
})

test('navigates to /worksheets from the navbar link', async ({
  context,
  page,
}) => {
  await signUp(context, 'Worksheets User')

  await page.goto('/dashboard')
  await page
    .getByRole('banner')
    .getByRole('link', { name: 'Worksheets' })
    .click()

  await expect(page).toHaveURL(/\/worksheets$/)
  await expect(page.getByRole('heading', { name: /worksheets/i })).toBeVisible()
})

test('navigates to /submissions from the navbar link', async ({
  context,
  page,
}) => {
  await signUp(context, 'Submissions User')

  await page.goto('/dashboard')
  await page
    .getByRole('banner')
    .getByRole('link', { name: 'Submissions' })
    .click()

  await expect(page).toHaveURL(/\/submissions$/)
  await expect(
    page.getByRole('heading', { name: /submissions/i }),
  ).toBeVisible()
})

test('shows the Units link before the Worksheets link in the navbar', async ({
  context,
  page,
}) => {
  await signUp(context, 'Units Link User')

  await page.goto('/dashboard')

  const navbar = page.getByRole('banner')
  await expect(navbar.getByRole('link', { name: 'Units' })).toBeVisible()
  // The link order is a DOM order check. AllTextContents returns the
  // links in document order.
  const names = await navbar.getByRole('link').allTextContents()
  expect(names.indexOf('Units')).toBeGreaterThan(-1)
  expect(names.indexOf('Units')).toBeLessThan(names.indexOf('Worksheets'))
})

test('navigates to /units from the navbar link', async ({
  context,
  page,
}) => {
  await signUp(context, 'Units Nav User')

  await page.goto('/dashboard')
  await page
    .getByRole('banner')
    .getByRole('link', { name: 'Units' })
    .click()

  await expect(page).toHaveURL(/\/units$/)
  await expect(page.getByRole('heading', { name: /units/i })).toBeVisible()
})

test('redirects /units to /login without a session', async ({ page }) => {
  await page.goto('/units')

  await expect(page).toHaveURL(/\/login\?redirect=%2Funits$/)
})

test('redirects /worksheets to /login without a session', async ({ page }) => {
  await page.goto('/worksheets')

  await expect(page).toHaveURL(/\/login\?redirect=%2Fworksheets$/)
})

test('redirects /submissions to /login without a session', async ({ page }) => {
  await page.goto('/submissions')

  await expect(page).toHaveURL(/\/login\?redirect=%2Fsubmissions$/)
})
