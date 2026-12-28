import { expect, test } from '@playwright/test'

import { signUp } from '../sign-up'

test('shows Icecreambat Admin - Home as the title on /', async ({ page }) => {
  await page.goto('/')

  await expect(page).toHaveTitle('Icecreambat Admin - Home')
})

test('shows Icecreambat Admin - Login as the title on /login', async ({
  page,
}) => {
  await page.goto('/login')

  await expect(page).toHaveTitle('Icecreambat Admin - Login')
})

test('shows Icecreambat Admin - Sign up as the title on /signup', async ({
  page,
}) => {
  await page.goto('/signup')

  await expect(page).toHaveTitle('Icecreambat Admin - Sign up')
})

test('shows the section title on each signed-in page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Page Title User', 'admin')

  const sections = [
    ['/dashboard', 'Dashboard'],
    ['/tracks', 'Tracks'],
    ['/units', 'Units'],
    ['/worksheets', 'Worksheets'],
    ['/submissions', 'Submissions'],
    ['/badges', 'Badges'],
  ] as const

  for (const [path, section] of sections) {
    await page.goto(path)
    await expect(page).toHaveTitle(`Icecreambat Admin - ${section}`)
  }
})

test('keeps the Tracks section title on nested track and assignment routes', async ({
  context,
  page,
}) => {
  await signUp(context, 'Page Title Nested User')
  const trackId = crypto.randomUUID()

  for (const path of [
    `/tracks/${trackId}`,
    `/tracks/${trackId}/assignments`,
    `/tracks/${trackId}/assignments/new`,
  ]) {
    await page.goto(path)
    await expect(page).toHaveTitle('Icecreambat Admin - Tracks')
  }
})

test('shows a section title on an unknown route instead of the starter title', async ({
  page,
}) => {
  await page.goto('/does-not-exist')

  await expect(page).toHaveTitle(/^Icecreambat Admin - .+$/)
  await expect(page).not.toHaveTitle('TanStack Start Starter')
})
