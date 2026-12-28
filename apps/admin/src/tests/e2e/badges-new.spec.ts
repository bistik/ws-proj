import { expect, test } from '../badge-fixture'
import type { Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { toasterList } from '../toaster'

// Small 1x1 PNG file for badge uploads.
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const PNG_BUFFER = Buffer.from(PNG_BASE64, 'base64')

// The title field of the create form.
function titleField(page: Page) {
  return page.getByLabel(/title/i)
}

// The image file input of the create form.
function imageField(page: Page) {
  return page.getByLabel(/image/i)
}

// The submit button of the create form.
function submitButton(page: Page) {
  return page.getByRole('button', { name: 'Create badge' })
}

// A small PNG file for the image field.
function pngFile() {
  return {
    name: 'badge.png',
    mimeType: 'image/png',
    buffer: PNG_BUFFER,
  }
}

// Watches the POST requests the browser makes, with an optional delay
// per request. The devtools pipe /__tsd is not traffic, so it is not
// counted.
async function badgePosts(page: Page, delayMs = 0) {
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
    if (route.request().method() !== 'POST') {
      await route.continue()
      return
    }
    await route.abort('connectionfailed')
  })
}

// React attaches its props to the form only after hydration. Before
// that, a fill never reaches the form state, and a click submits the
// form natively.
async function waitForHydration(page: Page) {
  await expect(page.locator('form')).toBeVisible()
  await page.waitForFunction(() => {
    const form = document.querySelector('form')
    return (
      form !== null &&
      Object.keys(form).some((key) => key.startsWith('__reactProps$'))
    )
  })
}

test('rejects an empty title without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge New Empty', 'admin')
  const posts = await badgePosts(page)

  await page.goto('/badges/new')
  await waitForHydration(page)
  await submitButton(page).click()

  await expect(
    page.getByText(/required|cannot be empty|enter a title/i),
  ).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('rejects a whitespace-only title without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge New Blank', 'admin')
  const posts = await badgePosts(page)

  await page.goto('/badges/new')
  await waitForHydration(page)
  await titleField(page).fill('   ')
  await submitButton(page).click()

  await expect(
    page.getByText(/required|cannot be empty|enter a title/i),
  ).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('rejects a title longer than 200 characters without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge New Long', 'admin')
  const posts = await badgePosts(page)

  await page.goto('/badges/new')
  await waitForHydration(page)
  await titleField(page).fill('a'.repeat(201))
  await imageField(page).setInputFiles(pngFile())
  await submitButton(page).click()

  await expect(page.getByText(/200|too long|at most/i)).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('rejects a missing image without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge New No Image', 'admin')
  const posts = await badgePosts(page)

  await page.goto('/badges/new')
  await waitForHydration(page)
  await titleField(page).fill('E2E Missing Image Badge')
  await submitButton(page).click()

  await expect(
    page.getByText(
      /image.*(required|enter|choose|select)|(required|enter|choose|select).*image/i,
    ),
  ).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('rejects an image over 2 MB without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge New Big Image', 'admin')
  const posts = await badgePosts(page)

  await page.goto('/badges/new')
  await waitForHydration(page)
  await titleField(page).fill('E2E Big Image Badge')
  await imageField(page).setInputFiles({
    name: 'badge.png',
    mimeType: 'image/png',
    buffer: Buffer.concat([PNG_BUFFER, Buffer.alloc(2 * 1024 * 1024)]),
  })
  await submitButton(page).click()

  await expect(
    page.getByText(/2 MB|2MB|too large|smaller|maximum/i),
  ).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('rejects an image with a wrong type without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge New Wrong Image', 'admin')
  const posts = await badgePosts(page)

  await page.goto('/badges/new')
  await waitForHydration(page)
  await titleField(page).fill('E2E Wrong Image Badge')
  await imageField(page).setInputFiles({
    name: 'badge.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not an image'),
  })
  await submitButton(page).click()

  await expect(page.getByText(/png|jpeg|webp|format|type/i)).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('rejects a file with an image MIME and non-image bytes without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge New Fake Image', 'admin')
  const posts = await badgePosts(page)

  await page.goto('/badges/new')
  await waitForHydration(page)
  await titleField(page).fill('E2E Fake Image Badge')
  await imageField(page).setInputFiles({
    name: 'fake.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not an image'),
  })
  await submitButton(page).click()

  await expect(page.getByText(/png|jpeg|webp|format|type/i)).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('creates a badge, confirms with a toast, and returns to the index', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge New Happy', 'admin')

  await page.goto('/badges/new')
  await waitForHydration(page)
  await titleField(page).fill('E2E Created Badge')
  await imageField(page).setInputFiles(pngFile())
  await submitButton(page).click()

  await expect(toasterList(page).getByText('Badge created')).toBeVisible()
  await expect(page).toHaveURL(/\/badges$/)

  const row = page
    .getByRole('table')
    .locator('tbody tr')
    .filter({ hasText: 'E2E Created Badge' })
  await expect(row).toBeVisible()
  await expect(
    row.getByRole('cell', { name: 'E2E Created Badge' }),
  ).toBeVisible()
  await expect(row.locator('td').nth(1)).toHaveText(
    /\/badge\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:png|jpg|webp)$/i,
  )
})

test('disables the submit button and sends only one request during a double submit', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge New Double', 'admin')
  const posts = await badgePosts(page, 750)

  await page.goto('/badges/new')
  await waitForHydration(page)
  const button = submitButton(page)
  await titleField(page).fill('E2E Double Badge')
  await imageField(page).setInputFiles(pngFile())

  // Two clicks in the same tick, before React re-renders with
  // disabled. The isSubmitting guard, not the state, blocks the second.
  await button.evaluate((el) => {
    const target = el as HTMLButtonElement
    target.click()
    target.click()
  })

  await expect(button).toBeDisabled()
  await expect(page.getByTestId('create-badge-spinner')).toBeVisible()
  await expect(page).toHaveURL(/\/badges$/)
  expect(posts.count).toBe(1)
})

test('shows an error and keeps the form values when the request fails', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge New Offline', 'admin')
  await abortPosts(page)

  await page.goto('/badges/new')
  await waitForHydration(page)
  await titleField(page).fill('E2E Offline Badge')
  await imageField(page).setInputFiles(pngFile())
  await submitButton(page).click()

  await expect(
    toasterList(page).getByText('Create badge failed. Try again.'),
  ).toBeVisible()
  await expect(titleField(page)).toHaveValue('E2E Offline Badge')
  const keptFileName = await imageField(page).evaluate((el) => {
    const input = el as HTMLInputElement
    return input.files?.[0]?.name ?? null
  })
  expect(keptFileName).toBe('badge.png')
  await expect(page).toHaveURL(/\/badges\/new$/)
})
