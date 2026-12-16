import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { ADMIN_URL, API_URL } from '../urls'

// Creates one track through the API with the session of the context.
// Returns the created row so a test can use the id and title.
async function createTrack(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/tracks`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; title: string }
}

// Creates one unit through the API with the session of the context.
// Returns the created row so a test can use the id and title.
async function createUnit(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/units`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; title: string }
}

// Links one unit to one track through the API with the session of the
// context.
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

// Reorders the units of one track through the API. The array order
// becomes the position order, starting at 1.
async function reorderTrackUnits(
  context: BrowserContext,
  trackId: string,
  unitIds: string[],
) {
  const res = await context.request.patch(
    `${API_URL}/api/v1/tracks/${trackId}/units`,
    { headers: { Origin: ADMIN_URL }, data: { unitIds } },
  )
  expect(res.status()).toBe(200)
}

// Soft deletes one track through the API with the session of the
// context.
async function deleteTrack(context: BrowserContext, trackId: string) {
  const res = await context.request.delete(
    `${API_URL}/api/v1/tracks/${trackId}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(204)
}

// The detail page of one track.
function trackUrl(trackId: string) {
  return `/tracks/${trackId}`
}

// The table row of one unit on the track detail page.
function unitRow(page: Page, title: string) {
  return page.getByRole('table').locator('tbody tr').filter({ hasText: title })
}

// Asserts that the page is the not-found state of one track.
async function expectTrackNotFound(page: Page, trackId: string) {
  await expect(page).toHaveURL(new RegExp(`${trackUrl(trackId)}$`))
  await expect(
    page.getByRole('heading', { name: 'Track not found' }),
  ).toBeVisible()
  await expect(
    page.getByText(
      'The track does not exist, was deleted, or belongs to another user.',
    ),
  ).toBeVisible()
}

test('shows the track title as the page heading', async ({ context, page }) => {
  await signUp(context, 'Track Detail Heading')
  const track = await createTrack(context, 'Algebra Track')

  await page.goto(trackUrl(track.id))

  await expect(
    page.getByRole('heading', { name: 'Algebra Track' }),
  ).toBeVisible()
})

test('lists the track units in position order with Position and Title columns', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track Detail Units')
  const track = await createTrack(context, 'Ordered Track')
  const first = await createUnit(context, 'Ordered Unit One')
  const second = await createUnit(context, 'Ordered Unit Two')
  const outside = await createUnit(context, 'Outside Unit')
  await addTrackUnit(context, track.id, first.id)
  await addTrackUnit(context, track.id, second.id)
  await reorderTrackUnits(context, track.id, [second.id, first.id])

  await page.goto(trackUrl(track.id))

  const table = page.getByRole('table')
  await expect(table).toBeVisible()
  await expect(table.locator('thead th')).toHaveText(['Position', 'Title'])
  await expect(table.locator('tbody tr')).toHaveCount(2)
  const firstRow = unitRow(page, second.title)
  await expect(firstRow).toBeVisible()
  await expect(
    firstRow.getByRole('cell', { name: '1', exact: true }),
  ).toBeVisible()
  const secondRow = unitRow(page, first.title)
  await expect(secondRow).toBeVisible()
  await expect(
    secondRow.getByRole('cell', { name: '2', exact: true }),
  ).toBeVisible()
  await expect(unitRow(page, outside.title)).toHaveCount(0)
})

test('links each unit title to the unit detail page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track Detail Links')
  const track = await createTrack(context, 'Linked Units Track')
  const units = [
    await createUnit(context, 'Linked Unit One'),
    await createUnit(context, 'Linked Unit Two'),
  ]
  for (const unit of units) {
    await addTrackUnit(context, track.id, unit.id)
  }

  await page.goto(trackUrl(track.id))

  for (const unit of units) {
    const link = unitRow(page, unit.title).getByRole('link', {
      name: unit.title,
    })
    await expect(link).toHaveAttribute('href', `/units/${unit.id}`)
  }
})

test('shows the empty state across two columns for a track with no units', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track Detail Empty')
  const track = await createTrack(context, 'Empty Track')

  await page.goto(trackUrl(track.id))

  const cell = page.getByRole('table').locator('tbody td')
  await expect(cell).toHaveText('No units in this track yet.')
  await expect(cell).toHaveAttribute('colspan', '2')
})

test('shows Track not found for an unknown track', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track Detail Unknown')
  const trackId = crypto.randomUUID()

  await page.goto(trackUrl(trackId))

  await expectTrackNotFound(page, trackId)
})

test('shows Track not found for a soft-deleted track', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track Detail Deleted')
  const track = await createTrack(context, 'Deleted Track')
  await deleteTrack(context, track.id)

  await page.goto(trackUrl(track.id))

  await expectTrackNotFound(page, track.id)
})

test('shows Track not found for a track of another user', async ({
  browser,
  page,
}) => {
  const otherContext = await browser.newContext()
  await signUp(page.context(), 'Track Detail Owner')
  await signUp(otherContext, 'Track Detail Foreign')
  const foreign = await createTrack(otherContext, 'Foreign Detail Track')
  await otherContext.close()

  await page.goto(trackUrl(foreign.id))

  await expectTrackNotFound(page, foreign.id)
})
