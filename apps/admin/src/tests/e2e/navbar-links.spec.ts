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
  await expect(
    navbar.getByRole('link', { name: 'Submissions' })
  ).toBeVisible()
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
    page.getByRole('heading', { name: /submissions/i })
  ).toBeVisible()
})

test('redirects /worksheets to /login without a session', async ({ page }) => {
  await page.goto('/worksheets')

  await expect(page).toHaveURL(/\/login\?redirect=%2Fworksheets$/)
})

test('redirects /submissions to /login without a session', async ({ page }) => {
  await page.goto('/submissions')

  await expect(page).toHaveURL(/\/login\?redirect=%2Fsubmissions$/)
})
