import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { ADMIN_URL, API_URL } from '../urls'

// Creates one unit through the API with the session of the
// context. Returns the created row so a test can use the id.
async function createUnit(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/units`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; title: string }
}

// Creates one worksheet through the API with the session of the
// context. An optional unitId links the worksheet to a unit.
async function createWorksheet(
  context: BrowserContext,
  title: string,
  unitId?: string,
) {
  const res = await context.request.post(`${API_URL}/api/v1/worksheets`, {
    headers: { Origin: ADMIN_URL },
    data: { title, ...(unitId ? { unitId } : {}) },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; title: string }
}

// Reads one worksheet through the API with the session of the
// context. Returns the row, so a test can assert the stored unit.
async function getWorksheet(context: BrowserContext, worksheetId: string) {
  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheetId}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  return (await res.json()) as { title: string; unitId: string | null }
}

// Soft deletes one unit through the API with the session of the
// context, so a test can load the edit page after the linked unit is gone.
async function deleteUnit(context: BrowserContext, unitId: string) {
  const res = await context.request.delete(
    `${API_URL}/api/v1/units/${unitId}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(204)
}

// The edit page of one worksheet.
function editUrl(worksheetId: string) {
  return `/worksheets/${worksheetId}/edit`
}

// The unit select of the edit form. The label is the accessible
// name. The combobox role filters out the router devtools rows.
// The options use the unit id as the value, the unit title as the
// text.
function unitSelect(page: Page) {
  return page.getByRole('combobox', { name: /unit/i })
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

test('shows a unit select with the active units of the user', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Select User')
  await createUnit(context, 'Algebra Select Unit')
  await createUnit(context, 'Geometry Select Unit')
  const worksheet = await createWorksheet(context, 'Select Display Worksheet')

  await page.goto(editUrl(worksheet.id))
  await waitForHydration(page)

  await expect(unitSelect(page)).toBeVisible()
  await expect(unitSelect(page)).toContainText('Algebra Select Unit')
  await expect(unitSelect(page)).toContainText('Geometry Select Unit')
})

test('shows an admin only the units of the worksheet owner', async ({
  browser,
  page,
}) => {
  await signUp(page.context(), 'Admin Unit Select Admin', 'admin')
  await createUnit(page.context(), 'Admin Owned Select Unit')
  const otherContext = await browser.newContext()
  await signUp(otherContext, 'Owner Unit Select Owner')
  await createUnit(otherContext, 'Owner Owned Select Unit')
  const worksheet = await createWorksheet(
    otherContext,
    'Owner Select Worksheet',
  )
  await otherContext.close()

  await page.goto(editUrl(worksheet.id))
  await waitForHydration(page)

  await expect(unitSelect(page)).toContainText('Owner Owned Select Unit')
  await expect(unitSelect(page)).not.toContainText('Admin Owned Select Unit')
})

test('preselects the unit of the worksheet', async ({ context, page }) => {
  await signUp(context, 'Unit Preselect User')
  const unit = await createUnit(context, 'Preselect Unit')
  const worksheet = await createWorksheet(
    context,
    'Preselect Worksheet',
    unit.id,
  )

  await page.goto(editUrl(worksheet.id))
  await waitForHydration(page)

  await expect(unitSelect(page)).toHaveValue(unit.id)
})

test('selects no unit and shows a No unit option for a worksheet without a unit', async ({
  context,
  page,
}) => {
  await signUp(context, 'No Unit User')
  const worksheet = await createWorksheet(context, 'No Unit Worksheet')

  await page.goto(editUrl(worksheet.id))
  await waitForHydration(page)

  await expect(unitSelect(page)).toHaveValue('')
  await expect(
    unitSelect(page).locator('option', { hasText: 'No unit' }),
  ).toHaveCount(1)
})

test('links the worksheet to the selected unit on save', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Link User')
  const unit = await createUnit(context, 'Link Target Unit')
  const worksheet = await createWorksheet(context, 'Link Worksheet')
  const posts = await trackPostBodies(page)

  await page.goto(editUrl(worksheet.id))
  await waitForHydration(page)
  await unitSelect(page).selectOption(unit.id)
  await submitButton(page).click()

  await expect(page).toHaveURL(`/worksheets/${worksheet.id}`)
  expect(posts.count).toBe(1)
  expect(posts.bodies[0]).toContain('unitId')

  const stored = await getWorksheet(context, worksheet.id)
  expect(stored.unitId).toBe(unit.id)
})

test('clears the unit link when the No unit option is saved', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Clear User')
  const unit = await createUnit(context, 'Clear Source Unit')
  const worksheet = await createWorksheet(context, 'Clear Worksheet', unit.id)
  const posts = await trackPostBodies(page)

  await page.goto(editUrl(worksheet.id))
  await waitForHydration(page)
  await unitSelect(page).selectOption({ label: 'No unit' })
  await submitButton(page).click()

  await expect(page).toHaveURL(`/worksheets/${worksheet.id}`)
  expect(posts.count).toBe(1)
  expect(posts.bodies[0]).toContain('unitId')

  const stored = await getWorksheet(context, worksheet.id)
  expect(stored.unitId).toBeNull()
})

test('detaches the linked worksheet from a deleted unit on the edit form', async ({
  context,
  page,
}) => {
  await signUp(context, 'Deleted Unit User')
  const unit = await createUnit(context, 'Soft Deleted Save Unit')
  const worksheet = await createWorksheet(
    context,
    'Deleted Unit Worksheet',
    unit.id,
  )
  await deleteUnit(context, unit.id)

  await page.goto(editUrl(worksheet.id))
  await waitForHydration(page)
  await expect(unitSelect(page)).toHaveValue('')
  await expect(
    unitSelect(page).locator('option', { hasText: 'No unit' }),
  ).toHaveCount(1)
  await titleField(page).fill('Deleted Unit Worksheet Renamed')
  await submitButton(page).click()

  await expect(page).toHaveURL(`/worksheets/${worksheet.id}`)
  const stored = await getWorksheet(context, worksheet.id)
  expect(stored.title).toBe('Deleted Unit Worksheet Renamed')
  expect(stored.unitId).toBeNull()
})
