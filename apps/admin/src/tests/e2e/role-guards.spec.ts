import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { ADMIN_URL, API_URL } from '../urls'

// Creates one track through the API with the session of the context.
async function createTrack(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/tracks`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; title: string }
}

// Creates one unit through the API with the session of the context.
async function createUnit(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/units`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; title: string }
}

// Creates one worksheet through the API with the session of the context.
async function createWorksheet(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/worksheets`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; title: string }
}

// Waits for a redirect to /login or a forbidden state at the same URL.
async function expectLoginOrForbidden(page: Page) {
  await expect
    .poll(async () => {
      if (new URL(page.url()).pathname === '/login') {
        return true
      }
      return page
        .getByText(/forbidden|access denied|not allowed|no access/i)
        .first()
        .isVisible()
        .catch(() => false)
    })
    .toBe(true)
}

// Waits for a redirect away from the path or a forbidden state there.
async function expectLeftPathOrForbidden(page: Page, path: string) {
  await expect
    .poll(async () => {
      if (new URL(page.url()).pathname !== path) {
        return true
      }
      return page
        .getByText(/forbidden|access denied|not allowed|no access/i)
        .first()
        .isVisible()
        .catch(() => false)
    })
    .toBe(true)
}

test('denies a pure user after email sign-in and signs the user out', async ({
  browser,
  page,
}) => {
  // A separate context creates the user without a session in the
  // browser context that fills the sign-in form.
  const setup = await browser.newContext()
  const email = await signUp(setup, 'Pure Sign In', 'user')
  await setup.close()

  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill('password123')
  await page.getByRole('button', { name: /^sign in$/i }).click()

  await expect(
    page
      .getByText(/access|allowed|authorized|forbidden|role|permission/i)
      .first(),
  ).toBeVisible()
  await expect(page).toHaveURL(/\/login(\?.*)?$/)

  const res = await page
    .context()
    .request.get(`${API_URL}/api/auth/get-session`)
  expect(res.status()).toBe(200)
  expect(await res.json()).toBe(null)
})

test('denies a pure user on a direct admin page URL', async ({
  context,
  page,
}) => {
  await signUp(context, 'Pure Direct', 'user')

  await page.goto('/dashboard')

  await expectLoginOrForbidden(page)
})

test('keeps a pure user on the home page', async ({ context, page }) => {
  await signUp(context, 'Pure Home', 'user')

  await page.goto('/')

  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByText(/welcome/i).first()).toBeVisible()
  await expect(page.getByText(/welcome back/i)).toHaveCount(0)
})

test('keeps a signed-in pure user on the login page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Pure Login', 'user')

  await page.goto('/login')

  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('button', { name: /^sign in$/i })).toBeVisible()
  await expect(page.getByText(/not allowed|access denied/i)).toHaveCount(0)
  const res = await context.request.get(`${API_URL}/api/auth/get-session`)
  expect(res.status()).toBe(200)
  expect(await res.json()).not.toBeNull()
})

test('shows a teacher the allowed nav links without admin links', async ({
  context,
  page,
}) => {
  await signUp(context, 'Teacher Nav', 'teacher')

  await page.goto('/dashboard')

  const navbar = page.getByRole('banner')
  for (const name of ['Tracks', 'Units', 'Worksheets', 'Submissions']) {
    await expect(navbar.getByRole('link', { name, exact: true })).toBeVisible()
  }
  await expect(
    navbar.getByRole('link', { name: 'Badges', exact: true }),
  ).toHaveCount(0)
  await expect(
    navbar.getByRole('link', { name: 'LLM Calls', exact: true }),
  ).toHaveCount(0)
})

test('denies a teacher on the badges page', async ({ context, page }) => {
  await signUp(context, 'Teacher Badges', 'teacher')

  await page.goto('/badges')

  await expectLeftPathOrForbidden(page, '/badges')
})

test('denies a teacher on a badge route', async ({ context, page }) => {
  await signUp(context, 'Teacher Badge Route', 'teacher')

  await page.goto('/badges/new')

  await expectLeftPathOrForbidden(page, '/badges/new')
})

test('denies a teacher on an uppercase badges path', async ({
  context,
  page,
}) => {
  await signUp(context, 'Teacher Badges Case', 'teacher')

  await page.goto('/BADGES')

  await expectLeftPathOrForbidden(page, '/BADGES')
})

test('denies a teacher on the LLM calls page', async ({ context, page }) => {
  await signUp(context, 'Teacher Llm Calls', 'teacher')

  await page.goto('/llm-calls')

  await expectLeftPathOrForbidden(page, '/llm-calls')
})

test('denies a teacher on an uppercase LLM calls path', async ({
  context,
  page,
}) => {
  await signUp(context, 'Teacher Llm Calls Case', 'teacher')

  await page.goto('/LLM-CALLS')

  await expectLeftPathOrForbidden(page, '/LLM-CALLS')
})

test('shows an admin all nav links and pages', async ({ context, page }) => {
  await signUp(context, 'Admin Nav', 'admin')

  await page.goto('/dashboard')

  const navbar = page.getByRole('banner')
  for (const name of [
    'Tracks',
    'Units',
    'Worksheets',
    'Submissions',
    'LLM Calls',
    'Badges',
  ]) {
    await expect(navbar.getByRole('link', { name, exact: true })).toBeVisible()
  }

  const pages = [
    ['/tracks', 'Tracks'],
    ['/units', 'Units'],
    ['/worksheets', 'Worksheets'],
    ['/submissions', 'Submissions'],
    ['/llm-calls', 'LLM Calls'],
    ['/badges', 'Badges'],
  ] as const
  for (const [path, heading] of pages) {
    await page.goto(path)
    await expect(
      page.getByRole('heading', { name: new RegExp(`^${heading}`) }),
    ).toBeVisible()
  }
})

test("denies a teacher another owner's content URLs", async ({
  browser,
  page,
}) => {
  const owner = await browser.newContext()
  await signUp(owner, 'Owner Teacher', 'teacher')
  const track = await createTrack(owner, 'Owner Track')
  const unit = await createUnit(owner, 'Owner Unit')
  const worksheet = await createWorksheet(owner, 'Owner Worksheet')
  await owner.close()

  await signUp(page.context(), 'Viewer Teacher', 'teacher')

  await page.goto(`/tracks/${track.id}`)
  await expect(
    page.getByRole('heading', {
      name: /Track not found|forbidden|access denied/i,
    }),
  ).toBeVisible()

  await page.goto(`/units/${unit.id}`)
  await expect(
    page.getByRole('heading', {
      name: /Unit not found|forbidden|access denied/i,
    }),
  ).toBeVisible()

  await page.goto(`/worksheets/${worksheet.id}`)
  await expect(
    page.getByRole('heading', {
      name: /Worksheet not found|forbidden|access denied/i,
    }),
  ).toBeVisible()
})
