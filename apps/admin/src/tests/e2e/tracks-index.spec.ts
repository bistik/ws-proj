import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { openActionsMenu, waitForHydration } from '../hydration'
import { ADMIN_URL, API_URL } from '../urls'

// Creates one track through the API with the session of the context.
// Returns the created row so a test can use the id and createdAt.
async function createTrack(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/tracks`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as {
    id: string
    title: string
    createdAt: string
  }
}

// Creates one unit through the API with the session of the context.
async function createUnit(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/units`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string }
}

// Links one unit to one track through the API. The listing shows the
// linked unit count of each track row.
async function addTrackUnit(
  context: BrowserContext,
  trackId: string,
  unitId: string,
) {
  const res = await context.request.post(
    `${API_URL}/api/v1/tracks/${trackId}/units`,
    { headers: { Origin: ADMIN_URL }, data: { unitId } },
  )
  expect(res.status()).toBe(201)
}

// Makes one track the primary track of the user through the API.
async function setPrimaryTrack(context: BrowserContext, trackId: string) {
  const res = await context.request.patch(
    `${API_URL}/api/v1/tracks/${trackId}`,
    { headers: { Origin: ADMIN_URL }, data: { isPrimary: true } },
  )
  expect(res.status()).toBe(200)
}

// The detail page of one track.
function trackUrl(trackId: string) {
  return `/tracks/${trackId}`
}

// The edit placeholder of one track.
function editUrl(trackId: string) {
  return `/tracks/${trackId}/edit`
}

// The table row of one track on the list page.
function trackRow(page: Page, title: string) {
  return page.getByRole('table').locator('tbody tr').filter({ hasText: title })
}

// Asserts that the page is the detail page of one track.
async function expectTrackPage(page: Page, trackId: string, title: string) {
  await expect(page).toHaveURL(new RegExp(`${trackUrl(trackId)}$`))
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
}

test('shows the Tracks link before the Units link in the navbar', async ({
  context,
  page,
}) => {
  await signUp(context, 'Tracks Link User')

  await page.goto('/dashboard')

  const navbar = page.getByRole('banner')
  await expect(navbar.getByRole('link', { name: 'Tracks' })).toBeVisible()
  // The link order is a DOM order check. AllTextContents returns the
  // links in document order.
  const names = await navbar.getByRole('link').allTextContents()
  expect(names.indexOf('Tracks')).toBeGreaterThan(-1)
  expect(names.indexOf('Tracks')).toBeLessThan(names.indexOf('Units'))
})

test('navigates to /tracks from the navbar link', async ({ context, page }) => {
  await signUp(context, 'Tracks Nav User')

  await page.goto('/dashboard')
  await page.getByRole('banner').getByRole('link', { name: 'Tracks' }).click()

  await expect(page).toHaveURL(/\/tracks$/)
  await expect(page.getByRole('heading', { name: 'Tracks' })).toBeVisible()
})

test('lists the tracks of the user in a table', async ({ context, page }) => {
  await signUp(context, 'Track List User')
  await createTrack(context, 'Algebra Track')
  await createTrack(context, 'Geometry Track')

  await page.goto('/tracks')

  const table = page.getByRole('table')
  await expect(table).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /title/i }),
  ).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /units/i }),
  ).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /primary/i }),
  ).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /created/i }),
  ).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /actions/i }),
  ).toBeVisible()
  await expect(table.getByRole('cell', { name: 'Algebra Track' })).toBeVisible()
  await expect(
    table.getByRole('cell', { name: 'Geometry Track' }),
  ).toBeVisible()
})

test('shows the unit count and the created date of each row', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track Count User')
  const track = await createTrack(context, 'Counted Track')
  const first = await createUnit(context, 'Linked Unit One')
  const second = await createUnit(context, 'Linked Unit Two')
  await addTrackUnit(context, track.id, first.id)
  await addTrackUnit(context, track.id, second.id)

  await page.goto('/tracks')

  const row = trackRow(page, 'Counted Track')
  await expect(row.getByRole('cell', { name: '2', exact: true })).toBeVisible()
  await expect(row).toContainText(track.createdAt.slice(0, 10))
})

test('shows Yes only for the primary track of the user', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track Primary User')
  const primary = await createTrack(context, 'Primary Track')
  await createTrack(context, 'Plain Track')
  await setPrimaryTrack(context, primary.id)

  await page.goto('/tracks')

  const primaryRow = trackRow(page, 'Primary Track')
  const plainRow = trackRow(page, 'Plain Track')
  await expect(
    primaryRow.getByRole('cell', { name: 'Yes', exact: true }),
  ).toBeVisible()
  await expect(
    plainRow.getByRole('cell', { name: 'Yes', exact: true }),
  ).toHaveCount(0)
})

test('opens the track page from the title link', async ({ context, page }) => {
  await signUp(context, 'Track Title Link User')
  const track = await createTrack(context, 'Title Link Track')

  await page.goto('/tracks')

  await page
    .getByRole('cell', { name: 'Title Link Track' })
    .getByRole('link', { name: 'Title Link Track' })
    .click()

  await expectTrackPage(page, track.id, 'Title Link Track')
})

test('opens the track page from the View menu item', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track View Menu User')
  const track = await createTrack(context, 'View Menu Track')

  await page.goto('/tracks')

  const row = trackRow(page, 'View Menu Track')
  await openActionsMenu(page, row)
  const viewItem = page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'View', exact: true })
  await expect(viewItem).toBeVisible()
  await waitForHydration(page, viewItem)
  await viewItem.click()

  await expectTrackPage(page, track.id, 'View Menu Track')
})

test('shows Assignments and Add assignment after View in each row menu', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track Assignments Menu User')
  await createTrack(context, 'First Assignments Menu Track')
  await createTrack(context, 'Second Assignments Menu Track')

  await page.goto('/tracks')

  for (const title of [
    'First Assignments Menu Track',
    'Second Assignments Menu Track',
  ]) {
    const row = trackRow(page, title)
    await openActionsMenu(page, row)
    const menu = page.getByRole('menu')
    await expect(
      menu.getByRole('menuitem', { name: 'Assignments', exact: true }),
    ).toBeVisible()
    await expect(
      menu.getByRole('menuitem', { name: 'Add assignment', exact: true }),
    ).toBeVisible()
    expect(await menu.getByRole('menuitem').allTextContents()).toEqual([
      'Edit',
      'View',
      'Assignments',
      'Add assignment',
    ])
    // Close the menu, so it does not overlap the next row.
    await row.getByRole('button', { name: 'Actions' }).click()
  }
})

test('opens the edit placeholder from the Edit menu item', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track Edit Menu User')
  const track = await createTrack(context, 'Edit Menu Track')

  await page.goto('/tracks')

  const row = trackRow(page, 'Edit Menu Track')
  await openActionsMenu(page, row)
  const editItem = page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Edit', exact: true })
  await expect(editItem).toBeVisible()
  await waitForHydration(page, editItem)
  await editItem.click()

  await expect(page).toHaveURL(new RegExp(`${editUrl(track.id)}$`))
  await expect(page.getByRole('heading', { name: 'Edit track' })).toBeVisible()
  await expect(
    page.getByText('Track editing is not implemented yet.'),
  ).toBeVisible()
})

test('opens the add form from the Add track link', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track Add Link User')
  // One track keeps the empty state away, so the header link is the
  // only Add track link on the page.
  await createTrack(context, 'Add Link Track')

  await page.goto('/tracks')

  await page.getByRole('link', { name: 'Add track' }).click()

  await expect(page).toHaveURL(/\/tracks\/new$/)
  await expect(page.getByRole('heading', { name: 'Add track' })).toBeVisible()
  await expect(page.getByLabel(/title/i)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Create track' })).toBeVisible()
  await expect(
    page.getByText('Track creation is not implemented yet.'),
  ).toHaveCount(0)
})

test('shows the empty state when the user has no tracks', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track Empty User')

  await page.goto('/tracks')

  await expect(page.getByRole('table')).toBeVisible()
  await expect(page.getByText('No tracks yet.')).toBeVisible()
  await expect(
    page.getByRole('table').getByRole('link', { name: 'Add track' }),
  ).toBeVisible()
})

test('shows only the tracks of the signed-in user', async ({
  browser,
  page,
}) => {
  // The page belongs to the test context. The second user lives in a
  // separate context, so the two sessions never share cookies.
  const otherContext = await browser.newContext()
  await signUp(page.context(), 'Track Owner User')
  await createTrack(page.context(), 'Owned Track')
  await signUp(otherContext, 'Track Other User')
  await createTrack(otherContext, 'Foreign Track')
  await otherContext.close()

  await page.goto('/tracks')

  const table = page.getByRole('table')
  await expect(table.getByRole('cell', { name: 'Owned Track' })).toBeVisible()
  await expect(table.getByRole('cell', { name: 'Foreign Track' })).toBeHidden()
})
