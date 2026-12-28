import { expect, test } from '../badge-fixture'
import type { BrowserContext, Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { ADMIN_URL, API_URL } from '../urls'

// Small 1x1 PNG file for badge uploads.
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

// Creates one badge through the API with the session of the context.
// Returns the created row so a test can use the id, title, url, and
// createdAt.
async function createBadge(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/badges`, {
    headers: { Origin: ADMIN_URL },
    multipart: {
      title,
      image: {
        name: 'badge.png',
        mimeType: 'image/png',
        buffer: Buffer.from(PNG_BASE64, 'base64'),
      },
    },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as {
    id: string
    title: string
    url: string
    createdAt: string
  }
}

// Soft deletes one badge through the API with the session of the
// context.
async function deleteBadge(context: BrowserContext, badgeId: string) {
  const res = await context.request.delete(
    `${API_URL}/api/v1/badges/${badgeId}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(204)
}

// The view page of one badge.
function badgeUrl(badgeId: string) {
  return `/badges/${badgeId}`
}

// Asserts that the page is the not-found state of one badge.
async function expectBadgeNotFound(page: Page, badgeId: string) {
  await expect(page).toHaveURL(new RegExp(`${badgeUrl(badgeId)}$`))
  await expect(
    page.getByRole('heading', { name: 'Badge not found' }),
  ).toBeVisible()
  await expect(page.getByText(/badge does not exist/i)).toBeVisible()
}

test('shows the badge title as the heading and the badge image', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Detail Content', 'admin')
  const badge = await createBadge(context, 'Detail Badge')

  await page.goto(badgeUrl(badge.id))

  await expect(
    page.getByRole('heading', { name: 'Detail Badge' }),
  ).toBeVisible()
  const image = page
    .getByRole('link', { name: 'Detail Badge', exact: true })
    .getByRole('img', { name: 'Detail Badge' })
  await expect(image).toBeVisible()
  await expect(image).toHaveAttribute('src', badge.url)
})

test('links the badge image to the image URL in a new tab safely', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Detail Image Link', 'admin')
  const badge = await createBadge(context, 'Image Link Badge')

  await page.goto(badgeUrl(badge.id))

  const link = page.getByRole('link', { name: 'Image Link Badge' })
  await expect(link).toHaveAttribute('href', badge.url)
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
})

test('shows the image URL as a link that opens in a new tab safely', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Detail URL Link', 'admin')
  const badge = await createBadge(context, 'URL Link Badge')

  await page.goto(badgeUrl(badge.id))

  const link = page.getByRole('link', { name: badge.url, exact: true })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', badge.url)
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
})

test('shows the created date as the ISO date prefix', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Detail Created', 'admin')
  const badge = await createBadge(context, 'Created Date Badge')

  await page.goto(badgeUrl(badge.id))

  await expect(page.getByText(badge.createdAt.slice(0, 10))).toBeVisible()
})

test('links the Edit badge action to the edit page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Detail Edit Link', 'admin')
  const badge = await createBadge(context, 'Edit Link Badge')

  await page.goto(badgeUrl(badge.id))

  const link = page.getByRole('link', { name: 'Edit badge' })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', `/badges/${badge.id}/edit`)
})

test('shows Badge not found for an unknown badge', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Detail Unknown', 'admin')
  const badgeId = crypto.randomUUID()

  await page.goto(badgeUrl(badgeId))

  await expectBadgeNotFound(page, badgeId)
})

test('shows Badge not found for a soft-deleted badge', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Detail Deleted', 'admin')
  const badge = await createBadge(context, 'Deleted Badge')
  await deleteBadge(context, badge.id)

  await page.goto(badgeUrl(badge.id))

  await expectBadgeNotFound(page, badge.id)
})

test('shows a badge of another user', async ({ browser, page }) => {
  const otherContext = await browser.newContext()
  await signUp(page.context(), 'Badge Detail Viewer', 'admin')
  await signUp(otherContext, 'Badge Detail Shared', 'admin')
  const shared = await createBadge(otherContext, 'Shared Badge')
  await otherContext.close()

  await page.goto(badgeUrl(shared.id))

  await expect(
    page.getByRole('heading', { name: 'Shared Badge' }),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Edit badge' }),
  ).toHaveAttribute('href', `/badges/${shared.id}/edit`)
})
