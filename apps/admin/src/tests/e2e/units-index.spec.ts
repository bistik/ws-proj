import { expect, test } from '@playwright/test'
import type { BrowserContext } from '@playwright/test'

import { signUp } from '../sign-up'
import { ADMIN_URL, API_URL } from '../urls'

// Creates one unit through the API with the session of the context.
// Returns the created row so a test can use the id and createdAt.
async function createUnit(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/units`, {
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

// Creates one track through the API with the session of the context.
async function createTrack(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/tracks`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; title: string }
}

// Links one unit to one track through the API with the session of the context.
async function linkUnitToTrack(
  context: BrowserContext,
  unitId: string,
  trackId: string,
) {
  const res = await context.request.patch(`${API_URL}/api/v1/units/${unitId}`, {
    headers: { Origin: ADMIN_URL },
    data: { trackId },
  })
  expect(res.status()).toBe(200)
}

// Creates one worksheet linked to a unit through the API. The listing
// shows the linked worksheet count of each unit row.
async function createWorksheetInUnit(
  context: BrowserContext,
  unitId: string,
  title: string,
) {
  const res = await context.request.post(`${API_URL}/api/v1/worksheets`, {
    headers: { Origin: ADMIN_URL },
    data: { title, unitId },
  })
  expect(res.status()).toBe(201)
}

test('lists the units of the user in a table', async ({ context, page }) => {
  await signUp(context, 'Unit List User')
  await createUnit(context, 'Algebra Unit')
  await createUnit(context, 'Geometry Unit')

  await page.goto('/units')

  const table = page.getByRole('table')
  await expect(table).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /title/i }),
  ).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /worksheets/i }),
  ).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /created/i }),
  ).toBeVisible()
  await expect(table.getByRole('cell', { name: 'Algebra Unit' })).toBeVisible()
  await expect(table.getByRole('cell', { name: 'Geometry Unit' })).toBeVisible()
})

test('shows the worksheet count and the created date of each row', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Count User')
  const unit = await createUnit(context, 'Counted Unit')
  await createWorksheetInUnit(context, unit.id, 'Linked Worksheet One')
  await createWorksheetInUnit(context, unit.id, 'Linked Worksheet Two')

  await page.goto('/units')

  const table = page.getByRole('table')
  const row = table.getByRole('row', { name: /counted unit/i })
  await expect(row.getByRole('cell', { name: '2', exact: true })).toBeVisible()
  await expect(row).toContainText(unit.createdAt.slice(0, 10))
})

test('shows No units yet when the user has no units', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Empty User')

  await page.goto('/units')

  await expect(page.getByRole('table')).toBeVisible()
  await expect(page.getByText('No units yet.')).toBeVisible()
})

// The row actions come from issue #103. The menu behavior has its
// own coverage in units-actions.spec.ts.
test('shows an actions column', async ({ context, page }) => {
  await signUp(context, 'Unit Plain User')
  await createUnit(context, 'Plain Unit')

  await page.goto('/units')

  const table = page.getByRole('table')
  // The table must exist first. Otherwise the header check would pass
  // on any page without a table.
  await expect(table).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /actions/i }),
  ).toBeVisible()
})

test('shows the track title as a link to the track detail page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Track Column User')
  const track = await createTrack(context, 'Column Track')
  const unit = await createUnit(context, 'Tracked Column Unit')
  await linkUnitToTrack(context, unit.id, track.id)

  await page.goto('/units')

  const table = page.getByRole('table')
  await expect(
    table.getByRole('columnheader', { name: /^track$/i }),
  ).toBeVisible()
  const row = table.getByRole('row', { name: /tracked column unit/i })
  const link = row.getByRole('link', { name: 'Column Track' })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', `/tracks/${track.id}`)
  await link.click()
  await expect(page).toHaveURL(new RegExp(`/tracks/${track.id}$`))
  await expect(
    page.getByRole('heading', { name: 'Column Track' }),
  ).toBeVisible()
})

test('shows an empty Track cell for a unit without a track', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit No Track Column User')
  await createUnit(context, 'Untracked Column Unit')

  await page.goto('/units')

  const table = page.getByRole('table')
  const headers = await table.locator('thead th').allTextContents()
  const trackIndex = headers.findIndex((name) => /^track$/i.test(name.trim()))
  expect(trackIndex).toBeGreaterThanOrEqual(0)
  const row = table.getByRole('row', { name: /untracked column unit/i })
  const cell = row.locator('td').nth(trackIndex)
  await expect(cell).toBeEmpty()
})
