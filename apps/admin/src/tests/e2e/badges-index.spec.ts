import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { openActionsMenu, waitForHydration } from '../hydration'
import { ADMIN_URL, API_URL } from '../urls'

// Small 1x1 PNG file for badge uploads.
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

// Creates one badge through the API with the session of the context.
// Returns the created row so a test can use the id, url, and createdAt.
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

// The view placeholder of one badge.
function badgeUrl(badgeId: string) {
  return `/badges/${badgeId}`
}

// The edit page of one badge.
function editUrl(badgeId: string) {
  return `/badges/${badgeId}/edit`
}

// The table row of one badge on the list page.
function badgeRow(page: Page, title: string) {
  return page.getByRole('table').locator('tbody tr').filter({ hasText: title })
}

// Asserts that the page is the view placeholder of one badge.
async function expectBadgeViewPlaceholder(page: Page, badgeId: string) {
  await expect(page).toHaveURL(new RegExp(`${badgeUrl(badgeId)}$`))
  await expect(page.getByRole('heading', { name: 'View badge' })).toBeVisible()
  await expect(
    page.getByText('The badge view is not implemented yet.'),
  ).toBeVisible()
}

test('shows the Badges link at the end of the navbar after Submissions', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badges Link User')

  await page.goto('/dashboard')

  const navbar = page.getByRole('banner')
  await expect(navbar.getByRole('link', { name: 'Badges' })).toBeVisible()
  // The link order is a DOM order check. AllTextContents returns the
  // links in document order.
  const names = await navbar.getByRole('link').allTextContents()
  expect(names.indexOf('Badges')).toBeGreaterThan(-1)
  expect(names.indexOf('Badges')).toBeGreaterThan(names.indexOf('Submissions'))
  expect(names[names.length - 1]).toBe('Badges')
})

test('navigates to /badges from the navbar link', async ({ context, page }) => {
  await signUp(context, 'Badges Nav User')

  await page.goto('/dashboard')
  await page.getByRole('banner').getByRole('link', { name: 'Badges' }).click()

  await expect(page).toHaveURL(/\/badges$/)
  await expect(page.getByRole('heading', { name: 'Badges' })).toBeVisible()
})

test('lists the badges of the user with title, URL, and created date', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge List User')
  const badge = await createBadge(context, 'Gold Star')

  await page.goto('/badges')

  const table = page.getByRole('table')
  await expect(table).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /title/i }),
  ).toBeVisible()
  await expect(table.getByRole('columnheader', { name: /url/i })).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /created/i }),
  ).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /actions/i }),
  ).toBeVisible()
  await expect(table.getByRole('cell', { name: 'Gold Star' })).toBeVisible()
  await expect(
    table.getByRole('cell', { name: badge.url, exact: true }),
  ).toBeVisible()
  await expect(badgeRow(page, 'Gold Star')).toContainText(
    badge.createdAt.slice(0, 10),
  )
})

test('renders the badge URL cell as a link to the image', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge URL Link User')
  const badge = await createBadge(context, 'URL Link Badge')

  await page.goto('/badges')

  const link = badgeRow(page, 'URL Link Badge').getByRole('link', {
    name: badge.url,
    exact: true,
  })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', badge.url)
})

test('sets the badge URL link to open in a new tab safely', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge URL Attributes User')
  const badge = await createBadge(context, 'URL Attributes Badge')

  await page.goto('/badges')

  const link = badgeRow(page, 'URL Attributes Badge').getByRole('link', {
    name: badge.url,
    exact: true,
  })
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
})

test('opens the badge image in a new page from the URL link', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge URL New Page User')
  const badge = await createBadge(context, 'URL New Page Badge')

  await page.goto('/badges')

  const link = badgeRow(page, 'URL New Page Badge').getByRole('link', {
    name: badge.url,
    exact: true,
  })
  await expect(link).toBeVisible()
  const newPagePromise = context.waitForEvent('page')
  await link.click()
  const newPage = await newPagePromise
  await expect(newPage).toHaveURL(badge.url)
})

test('opens the view placeholder from the title link', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Title Link User')
  const badge = await createBadge(context, 'Title Link Badge')

  await page.goto('/badges')

  await page
    .getByRole('cell', { name: 'Title Link Badge' })
    .getByRole('link', { name: 'Title Link Badge' })
    .click()

  await expectBadgeViewPlaceholder(page, badge.id)
})

test('opens the view placeholder from the View menu item', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge View Menu User')
  const badge = await createBadge(context, 'View Menu Badge')

  await page.goto('/badges')

  const row = badgeRow(page, 'View Menu Badge')
  await openActionsMenu(page, row)
  const viewItem = page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'View', exact: true })
  await expect(viewItem).toBeVisible()
  await waitForHydration(page, viewItem)
  await viewItem.click()

  await expectBadgeViewPlaceholder(page, badge.id)
})

test('opens the edit form from the Edit menu item', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Edit Menu User')
  const badge = await createBadge(context, 'Edit Menu Badge')

  await page.goto('/badges')

  const row = badgeRow(page, 'Edit Menu Badge')
  await openActionsMenu(page, row)
  const editItem = page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Edit', exact: true })
  await expect(editItem).toBeVisible()
  await waitForHydration(page, editItem)
  await editItem.click()

  await expect(page).toHaveURL(new RegExp(`${editUrl(badge.id)}$`))
  await expect(page.getByRole('heading', { name: 'Edit badge' })).toBeVisible()
  await expect(page.getByLabel(/title/i)).toHaveValue('Edit Menu Badge')
  await expect(
    page.getByRole('link', { name: badge.url, exact: true }),
  ).toBeVisible()
})

test('opens the add form from the Add badge link', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Add Link User')
  // One badge keeps the empty state away, so the header link is the
  // only Add badge link on the page.
  await createBadge(context, 'Add Link Badge')

  await page.goto('/badges')

  await page.getByRole('link', { name: 'Add badge' }).click()

  await expect(page).toHaveURL(/\/badges\/new$/)
  await expect(page.getByRole('heading', { name: 'Add badge' })).toBeVisible()
  await expect(page.getByLabel(/title/i)).toBeVisible()
  const image = page.getByLabel(/image/i)
  await expect(image).toHaveAttribute('type', 'file')
  await expect(image).toHaveAttribute(
    'accept',
    'image/png,image/jpeg,image/webp',
  )
})

test('shows the empty state when the user has no badges', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Empty User')

  await page.goto('/badges')

  await expect(page.getByRole('table')).toBeVisible()
  await expect(page.getByText('No badges yet.')).toBeVisible()
  await expect(
    page.getByRole('table').getByRole('link', { name: 'Add badge' }),
  ).toBeVisible()
})

test('shows only the badges of the signed-in user', async ({
  browser,
  page,
}) => {
  // The page belongs to the test context. The second user lives in a
  // separate context, so the two sessions never share cookies.
  const otherContext = await browser.newContext()
  await signUp(page.context(), 'Badge Owner User')
  await createBadge(page.context(), 'Owned Badge')
  await signUp(otherContext, 'Badge Other User')
  await createBadge(otherContext, 'Foreign Badge')
  await otherContext.close()

  await page.goto('/badges')

  const table = page.getByRole('table')
  await expect(table.getByRole('cell', { name: 'Owned Badge' })).toBeVisible()
  await expect(table.getByRole('cell', { name: 'Foreign Badge' })).toBeHidden()
})
