import { expect, test } from '../badge-fixture'
import type { BrowserContext, Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { waitForHydration } from '../hydration'
import { toasterList } from '../toaster'
import { ADMIN_URL, API_URL } from '../urls'

// Small 1x1 PNG file for badge uploads.
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const PNG_BUFFER = Buffer.from(PNG_BASE64, 'base64')

// Creates one badge through the API with the session of the context.
// Returns the created row so a test can use the id, title, and url.
async function createBadge(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/badges`, {
    headers: { Origin: ADMIN_URL },
    multipart: {
      title,
      image: {
        name: 'badge.png',
        mimeType: 'image/png',
        buffer: PNG_BUFFER,
      },
    },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as {
    id: string
    title: string
    url: string
  }
}

// Reads one badge through the API with the session of the context.
async function getBadge(context: BrowserContext, badgeId: string) {
  const res = await context.request.get(`${API_URL}/api/v1/badges/${badgeId}`, {
    headers: { Origin: ADMIN_URL },
  })
  expect(res.status()).toBe(200)
  return (await res.json()) as { id: string; title: string; url: string }
}

// Soft deletes one badge through the API with the session of the
// context, so a save answers 404.
async function deleteBadge(context: BrowserContext, badgeId: string) {
  const res = await context.request.delete(
    `${API_URL}/api/v1/badges/${badgeId}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(204)
}

// The edit page of one badge.
function editUrl(badgeId: string) {
  return `/badges/${badgeId}/edit`
}

// The title field of the edit form. The label is the anchor.
function titleField(page: Page) {
  return page.getByLabel(/title/i)
}

// The image file input of the edit form. The label is the anchor.
function imageField(page: Page) {
  return page.getByLabel(/image/i)
}

// The submit button of the edit form.
function submitButton(page: Page) {
  return page.getByRole('button', { name: /save/i })
}

// The table row of one badge on the list page.
function badgeRow(page: Page, title: string) {
  return page.getByRole('table').locator('tbody tr').filter({ hasText: title })
}

// A small PNG file for the image field.
function pngFile() {
  return {
    name: 'badge.png',
    mimeType: 'image/png',
    buffer: PNG_BUFFER,
  }
}

// Waits until the edit form is visible and React controls it.
async function waitForEditForm(page: Page) {
  const form = page.locator('form')
  await expect(form).toBeVisible()
  await waitForHydration(page, form)
}

// Watches the POST requests the browser makes, with an optional delay
// per request. /__tsd is not traffic, so it is not counted.
async function trackPosts(page: Page, delayMs = 0) {
  let count = 0
  await page.route('**/*', async (route) => {
    const request = route.request()
    const isTraffic =
      request.method() === 'POST' && !request.url().includes('/__tsd/')
    if (!isTraffic) {
      await route.continue()
      return
    }
    count += 1
    if (delayMs > 0) {
      await page.waitForTimeout(delayMs)
    }
    await route.continue()
  })
  return {
    get count() {
      return count
    },
  }
}

// Aborts every POST the browser makes, like a network failure.
async function abortPosts(page: Page) {
  await page.route('**/*', async (route) => {
    const request = route.request()
    if (request.method() !== 'POST' || request.url().includes('/__tsd/')) {
      await route.continue()
      return
    }
    await route.abort('connectionfailed')
  })
}

test('shows the stored title and the image URL link with safe new-tab attributes', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Edit Prefill', 'admin')
  const badge = await createBadge(context, 'Prefill Badge')

  await page.goto(editUrl(badge.id))
  await waitForEditForm(page)

  await expect(titleField(page)).toHaveValue('Prefill Badge')
  const link = page.getByRole('link', { name: badge.url, exact: true })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', badge.url)
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
})

test('saves a valid title change, shows the toast, and returns to the list', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Edit Title', 'admin')
  const badge = await createBadge(context, 'Original Badge Title')

  await page.goto(editUrl(badge.id))
  await waitForEditForm(page)
  await titleField(page).fill('Updated Badge Title')
  await submitButton(page).click()

  await expect(toasterList(page).getByText('Badge saved')).toBeVisible()
  await expect(page).toHaveURL(/\/badges$/)
  await expect(
    page.getByRole('cell', { name: 'Updated Badge Title' }),
  ).toBeVisible()
  await expect(
    page.getByRole('cell', { name: 'Original Badge Title' }),
  ).toHaveCount(0)
  const stored = await getBadge(context, badge.id)
  expect(stored.title).toBe('Updated Badge Title')
  expect(stored.url).toBe(badge.url)
})

test('replaces the image with a new PNG and changes the badge URL', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Edit Image', 'admin')
  const badge = await createBadge(context, 'Image Badge')

  await page.goto(editUrl(badge.id))
  await waitForEditForm(page)
  await imageField(page).setInputFiles(pngFile())
  await submitButton(page).click()

  await expect(toasterList(page).getByText('Badge saved')).toBeVisible()
  await expect(page).toHaveURL(/\/badges$/)
  const stored = await getBadge(context, badge.id)
  expect(stored.url).not.toBe(badge.url)
  expect(stored.url).toMatch(/\.png$/i)
  await expect(
    badgeRow(page, 'Image Badge').getByRole('link', {
      name: stored.url,
      exact: true,
    }),
  ).toBeVisible()
})

test('rejects an empty title without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Edit Empty Title', 'admin')
  const badge = await createBadge(context, 'Empty Title Badge')
  const posts = await trackPosts(page)

  await page.goto(editUrl(badge.id))
  await waitForEditForm(page)
  await titleField(page).fill('')
  await submitButton(page).click()

  await expect(
    page.getByText(/required|cannot be empty|enter a title/i),
  ).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
  await expect(page).toHaveURL(editUrl(badge.id))
})

test('rejects an invalid image without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Edit Invalid Image', 'admin')
  const badge = await createBadge(context, 'Invalid Image Badge')
  const posts = await trackPosts(page)

  await page.goto(editUrl(badge.id))
  await waitForEditForm(page)
  await imageField(page).setInputFiles({
    name: 'badge.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not an image'),
  })
  await submitButton(page).click()

  await expect(
    page.getByText('The image must be a PNG, JPEG, or WebP file.'),
  ).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
  await expect(page).toHaveURL(editUrl(badge.id))
})

test('sends one request and disables the button on a double submit', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Edit Double', 'admin')
  const badge = await createBadge(context, 'Double Submit Badge')
  const posts = await trackPosts(page, 750)

  await page.goto(editUrl(badge.id))
  await waitForEditForm(page)
  const button = submitButton(page)
  await titleField(page).fill('Double Submit Updated')

  // Two clicks in the same tick, before React re-renders with
  // disabled. The isSubmitting guard, not the state, blocks the second.
  await button.evaluate((el) => {
    const target = el as HTMLButtonElement
    target.click()
    target.click()
  })

  await expect(button).toBeDisabled()
  await expect(button.locator('.animate-spin')).toBeVisible()
  await expect(page).toHaveURL(/\/badges$/)
  expect(posts.count).toBe(1)
})

test('shows an error toast and keeps the form values when the request fails', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Edit Failure', 'admin')
  const badge = await createBadge(context, 'Failure Badge')
  await abortPosts(page)

  await page.goto(editUrl(badge.id))
  await waitForEditForm(page)
  await titleField(page).fill('Failure Updated Title')
  await imageField(page).setInputFiles(pngFile())
  await submitButton(page).click()

  await expect(toasterList(page).getByText(/failed|try again/i)).toBeVisible()
  await expect(titleField(page)).toHaveValue('Failure Updated Title')
  const keptFileName = await imageField(page).evaluate((el) => {
    const input = el as HTMLInputElement
    return input.files?.[0]?.name ?? null
  })
  expect(keptFileName).toBe('badge.png')
  await expect(page).toHaveURL(editUrl(badge.id))
})

test('shows Badge not found for an unknown badge', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Edit Unknown', 'admin')
  await page.goto(editUrl(crypto.randomUUID()))

  await expect(
    page.getByRole('heading', { name: 'Badge not found' }),
  ).toBeVisible()
})

test('loads the edit form for a badge of another user', async ({
  browser,
  page,
}) => {
  const otherContext = await browser.newContext()
  await signUp(page.context(), 'Badge Edit Viewer', 'admin')
  await signUp(otherContext, 'Badge Edit Shared', 'admin')
  const shared = await createBadge(otherContext, 'Shared Badge')
  await otherContext.close()

  await page.goto(editUrl(shared.id))
  await waitForEditForm(page)

  await expect(
    page.getByRole('heading', { name: 'Edit badge' }),
  ).toBeVisible()
  await expect(titleField(page)).toHaveValue('Shared Badge')
})

test('shows an error toast and returns to the list when the badge is missing on save', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Edit Deleted', 'admin')
  const badge = await createBadge(context, 'Deleted Badge')

  await page.goto(editUrl(badge.id))
  await waitForEditForm(page)
  await deleteBadge(context, badge.id)
  await titleField(page).fill('Deleted Badge Updated')
  await submitButton(page).click()

  await expect(
    toasterList(page).getByText(/not found|failed|try again/i),
  ).toBeVisible()
  await expect(page).toHaveURL(/\/badges$/)
  await expect(page.getByRole('cell', { name: 'Deleted Badge' })).toHaveCount(0)
})
