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
