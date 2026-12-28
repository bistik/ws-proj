import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { ADMIN_URL, API_URL } from '../urls'

// Creates one track through the API with the session of the
// context. Returns the created row so a test can use the id.
async function createTrack(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/tracks`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; title: string }
}

// Creates one unit through the API with the session of the context.
// Returns the created row so a test can use the id.
async function createUnit(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/units`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; title: string }
}

// Links one unit to one track through the API with the session of
// the context, so a test can load a stored track link.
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

// Reads one unit through the API with the session of the context.
// Returns the row, so a test can assert the stored track link.
async function getUnit(context: BrowserContext, unitId: string) {
  const res = await context.request.get(`${API_URL}/api/v1/units/${unitId}`, {
    headers: { Origin: ADMIN_URL },
  })
  expect(res.status()).toBe(200)
  return (await res.json()) as { title: string; trackId: string | null }
}

// The edit page of one unit.
function editUrl(unitId: string) {
  return `/units/${unitId}/edit`
}

// The detail page of one unit.
function unitUrl(unitId: string) {
  return `/units/${unitId}`
}

// The track select of the edit form. The label is the accessible
// name. The options use the track id as the value, the track title
// as the text.
function trackSelect(page: Page) {
  return page.getByRole('combobox', { name: /track/i })
}

// The submit button of the edit form.
function submitButton(page: Page) {
  return page.getByRole('button', { name: /save/i })
}

// The title field of the edit form. The label is the accessible
// name.
function titleField(page: Page) {
  return page.getByLabel(/title/i)
}

// Watches the POST requests the browser makes and records their
// bodies. The update runs through a server function, which the
// browser sends as one POST. /__tsd is not counted.
async function trackPostBodies(page: Page) {
  const bodies: string[] = []
  await page.route('**/*', async (route) => {
    const request = route.request()
    const isTraffic =
      request.method() === 'POST' && !request.url().includes('/__tsd/')
    if (!isTraffic) {
      await route.continue()
      return
    }
    bodies.push(request.postData() ?? '')
    await route.continue()
  })
  return {
    get count() {
      return bodies.length
    },
    bodies,
  }
}

// React attaches its props to the form only after hydration. Before
// that, a select never reaches the form state, and a click submits
// the form natively.
async function waitForHydration(page: Page) {
  await page.waitForFunction(() => {
    const form = document.querySelector('form')
    return (
      form !== null &&
      Object.keys(form).some((key) => key.startsWith('__reactProps$'))
    )
  })
}

test('shows the stored track as selected', async ({ context, page }) => {
  await signUp(context, 'Track Preselect User')
  const track = await createTrack(context, 'Preselect Track')
  const unit = await createUnit(context, 'Preselect Unit')
  await addTrackUnit(context, track.id, unit.id)

  await page.goto(editUrl(unit.id))
  await waitForHydration(page)

  await expect(trackSelect(page)).toBeVisible()
  await expect(trackSelect(page)).toHaveValue(track.id)
  await expect(
    trackSelect(page).locator('option', { hasText: 'No track' }),
  ).toHaveCount(1)
})

test('shows the No track option for a unit without a track', async ({
  context,
  page,
}) => {
  await signUp(context, 'No Track User')
  const unit = await createUnit(context, 'No Track Unit')

  await page.goto(editUrl(unit.id))
  await waitForHydration(page)

  await expect(trackSelect(page)).toBeVisible()
  await expect(trackSelect(page)).toHaveValue('')
  await expect(
    trackSelect(page).locator('option', { hasText: 'No track' }),
  ).toHaveCount(1)
})

test('excludes a track of another user from the options', async ({
  browser,
  page,
}) => {
  // The other user lives in a separate context, so the two sessions
  // never share cookies.
  const otherContext = await browser.newContext()
  await signUp(page.context(), 'Track Owner User')
  await createTrack(page.context(), 'Owned Select Track')
  await signUp(otherContext, 'Track Foreign User')
  await createTrack(otherContext, 'Foreign Select Track')
  await otherContext.close()
  const unit = await createUnit(page.context(), 'Owned Track Unit')

  await page.goto(editUrl(unit.id))
  await waitForHydration(page)

  await expect(trackSelect(page)).toBeVisible()
  await expect(trackSelect(page)).toContainText('Owned Select Track')
  await expect(trackSelect(page)).not.toContainText('Foreign Select Track')
})

test('shows an admin only the tracks of the unit owner', async ({
  browser,
  page,
}) => {
  await signUp(page.context(), 'Admin Track Select Admin', 'admin')
  await createTrack(page.context(), 'Admin Owned Select Track')
  const otherContext = await browser.newContext()
  await signUp(otherContext, 'Owner Track Select Owner')
  await createTrack(otherContext, 'Owner Owned Select Track')
  const unit = await createUnit(otherContext, 'Owner Select Track Unit')
  await otherContext.close()

  await page.goto(editUrl(unit.id))
  await waitForHydration(page)

  await expect(trackSelect(page)).toContainText('Owner Owned Select Track')
  await expect(trackSelect(page)).not.toContainText('Admin Owned Select Track')
})

test('links the unit to the selected track on save and shows the track on the detail page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track Link User')
  const track = await createTrack(context, 'Link Target Track')
  const unit = await createUnit(context, 'Link Unit')

  await page.goto(editUrl(unit.id))
  await waitForHydration(page)
  await expect(trackSelect(page)).toBeVisible()
  await trackSelect(page).selectOption(track.id)
  await submitButton(page).click()

  await expect(page).toHaveURL(/\/units$/)
  const stored = await getUnit(context, unit.id)
  expect(stored.trackId).toBe(track.id)

  await page.goto(unitUrl(unit.id))
  await expect(page.getByRole('heading', { name: 'Link Unit' })).toBeVisible()
  await expect(page.getByText('Link Target Track')).toBeVisible()
})

test('clears the track link when the No track option is saved', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track Clear User')
  const track = await createTrack(context, 'Clear Source Track')
  const unit = await createUnit(context, 'Clear Unit')
  await addTrackUnit(context, track.id, unit.id)

  await page.goto(editUrl(unit.id))
  await waitForHydration(page)
  await expect(trackSelect(page)).toBeVisible()
  await trackSelect(page).selectOption({ label: 'No track' })
  await submitButton(page).click()

  await expect(page).toHaveURL(/\/units$/)
  const stored = await getUnit(context, unit.id)
  expect(stored.trackId).toBeNull()
})

test('sends no trackId when the track selection did not change', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track Unchanged User')
  const track = await createTrack(context, 'Unchanged Track')
  const unit = await createUnit(context, 'Unchanged Unit')
  await addTrackUnit(context, track.id, unit.id)
  const posts = await trackPostBodies(page)

  await page.goto(editUrl(unit.id))
  await waitForHydration(page)
  await expect(trackSelect(page)).toBeVisible()
  await expect(trackSelect(page)).toHaveValue(track.id)
  await titleField(page).fill('Unchanged Unit Renamed')
  await submitButton(page).click()

  await expect(page).toHaveURL(/\/units$/)
  expect(posts.count).toBe(1)
  expect(posts.bodies[0]).not.toContain('trackId')

  const stored = await getUnit(context, unit.id)
  expect(stored.title).toBe('Unchanged Unit Renamed')
  expect(stored.trackId).toBe(track.id)
})

test('shows a fallback option with the stored track id when the track is not in the list and saves without changing it', async ({
  context,
  page,
}) => {
  await signUp(context, 'Stale Track User')
  const unit = await createUnit(context, 'Stale Track Unit')
  // The edit page loads up to 100 tracks in creation order. 100 older
  // tracks push the linked track past that cap, so it is missing from
  // the loaded list, like a soft-deleted track.
  for (let index = 1; index <= 100; index += 1) {
    await createTrack(context, `Bulk Track ${String(index).padStart(3, '0')}`)
  }
  const track = await createTrack(context, 'Stale Linked Track')
  await addTrackUnit(context, track.id, unit.id)

  await page.goto(editUrl(unit.id))
  await waitForHydration(page)
  await expect(trackSelect(page)).toBeVisible()
  await expect(trackSelect(page)).toHaveValue(track.id)
  await expect(
    trackSelect(page).locator('option', { hasText: track.id }),
  ).toHaveCount(1)
  await titleField(page).fill('Stale Track Unit Renamed')
  await submitButton(page).click()

  await expect(page).toHaveURL(/\/units$/)
  const stored = await getUnit(context, unit.id)
  expect(stored.title).toBe('Stale Track Unit Renamed')
  expect(stored.trackId).toBe(track.id)
})

test('shows the track title on the unit detail page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track Detail User')
  const track = await createTrack(context, 'Detail Visible Track')
  const unit = await createUnit(context, 'Detail Track Unit')
  await addTrackUnit(context, track.id, unit.id)

  await page.goto(unitUrl(unit.id))

  await expect(
    page.getByRole('heading', { name: 'Detail Track Unit' }),
  ).toBeVisible()
  await expect(page.getByText('Detail Visible Track')).toBeVisible()
})

test('shows No track on the unit detail page when the unit has no track', async ({
  context,
  page,
}) => {
  // The name must not contain the words of the assertion below. The
  // navbar shows the name in the DOM, so it would add a second match.
  await signUp(context, 'Detail Empty Link User')
  const unit = await createUnit(context, 'Detail Empty Link Unit')

  await page.goto(unitUrl(unit.id))

  await expect(
    page.getByRole('heading', { name: 'Detail Empty Link Unit' }),
  ).toBeVisible()
  await expect(page.getByText('No track')).toBeVisible()
})
