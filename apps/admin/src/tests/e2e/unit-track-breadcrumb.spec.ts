import { expect, test } from '@playwright/test'
import type { BrowserContext } from '@playwright/test'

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

// The detail page of one unit.
function unitUrl(unitId: string) {
  return `/units/${unitId}`
}

// The detail page of one track.
function trackUrl(trackId: string) {
  return `/tracks/${trackId}`
}

test('shows a track breadcrumb with a link and the unit title for a tracked unit', async ({
  context,
  page,
}) => {
  await signUp(context, 'Breadcrumb Tracked User')
  const track = await createTrack(context, 'Crumb Track')
  const unit = await createUnit(context, 'Crumb Unit')
  await addTrackUnit(context, track.id, unit.id)

  await page.goto(unitUrl(unit.id))

  const nav = page.getByRole('navigation', { name: 'Breadcrumb' })
  await expect(nav).toBeVisible()
  const link = nav.getByRole('link', { name: 'Crumb Track' })
  await expect(link).toHaveAttribute('href', trackUrl(track.id))
  await expect(nav.getByText('Crumb Unit')).toBeVisible()
  await expect(nav).toContainText('/')
})

test('opens the track page from the unit breadcrumb link', async ({
  context,
  page,
}) => {
  await signUp(context, 'Breadcrumb Link User')
  const track = await createTrack(context, 'Open Crumb Track')
  const unit = await createUnit(context, 'Open Crumb Unit')
  await addTrackUnit(context, track.id, unit.id)

  await page.goto(unitUrl(unit.id))

  const nav = page.getByRole('navigation', { name: 'Breadcrumb' })
  const link = nav.getByRole('link', { name: 'Open Crumb Track' })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', trackUrl(track.id))
  await link.click()

  await expect(page).toHaveURL(new RegExp(`${trackUrl(track.id)}$`))
  await expect(
    page.getByRole('heading', { name: 'Open Crumb Track' }),
  ).toBeVisible()
})

test('shows (No Track) as text and not a link for an untracked unit', async ({
  context,
  page,
}) => {
  await signUp(context, 'Breadcrumb No Track')
  const unit = await createUnit(context, 'Untracked Crumb Unit')

  await page.goto(unitUrl(unit.id))

  const nav = page.getByRole('navigation', { name: 'Breadcrumb' })
  await expect(nav).toBeVisible()
  await expect(nav.getByText('(No Track)')).toBeVisible()
  await expect(nav.getByRole('link', { name: '(No Track)' })).toHaveCount(0)
  await expect(nav.getByText('Untracked Crumb Unit')).toBeVisible()
})

test('shows (No Track) for a unit whose track was deleted', async ({
  context,
  page,
}) => {
  await signUp(context, 'Breadcrumb Deleted Track')
  const track = await createTrack(context, 'Deleted Crumb Track')
  const unit = await createUnit(context, 'Deleted Crumb Unit')
  await addTrackUnit(context, track.id, unit.id)
  const deleteRes = await context.request.delete(
    `${API_URL}/api/v1/tracks/${track.id}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(deleteRes.status()).toBe(204)

  await page.goto(unitUrl(unit.id))

  const nav = page.getByRole('navigation', { name: 'Breadcrumb' })
  await expect(nav.getByText('(No Track)')).toBeVisible()
  await expect(nav.getByText('Deleted Crumb Unit')).toBeVisible()
})

test('shows no old Track paragraph on the unit detail page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Breadcrumb Old Text')
  const track = await createTrack(context, 'Old Paragraph Track')
  const unit = await createUnit(context, 'Old Paragraph Unit')
  await addTrackUnit(context, track.id, unit.id)

  await page.goto(unitUrl(unit.id))

  await expect(
    page.getByRole('heading', { name: 'Old Paragraph Unit' }),
  ).toBeVisible()
  await expect(page.getByText(/^Track:/)).toHaveCount(0)
})
