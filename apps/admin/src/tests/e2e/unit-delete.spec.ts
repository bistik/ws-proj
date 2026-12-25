import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { openActionsMenu, waitForHydration } from '../hydration'
import { ADMIN_URL, API_URL } from '../urls'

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

// Soft deletes one unit through the API with the session of the
// context.
async function deleteUnit(context: BrowserContext, unitId: string) {
  const res = await context.request.delete(`${API_URL}/api/v1/units/${unitId}`, {
    headers: { Origin: ADMIN_URL },
  })
  expect(res.status()).toBe(204)
}

// The table row of one unit on the list page.
function unitRow(page: Page, title: string) {
  return page.getByRole('table').locator('tbody tr').filter({ hasText: title })
}

// Opens the delete confirm dialog of one unit row.
async function openDeleteDialog(page: Page, title: string) {
  const row = unitRow(page, title)
  await openActionsMenu(page, row)
  const deleteItem = page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Delete unit', exact: true })
  await expect(deleteItem).toBeVisible()
  await waitForHydration(page, deleteItem)
  await deleteItem.click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toBeVisible()
  return dialog
}

test('states the worksheet count and consequence in the delete confirm prompt', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Delete Count')
  const unit = await createUnit(context, 'Linked Unit')
  await createWorksheet(context, 'Linked One', unit.id)
  await createWorksheet(context, 'Linked Two', unit.id)
  await createWorksheet(context, 'Linked Three', unit.id)

  await page.goto('/units')

  const dialog = await openDeleteDialog(page, 'Linked Unit')
  await expect(dialog).toContainText(/3 worksheets will have no unit/i)
})

test('keeps the current delete confirm wording when no worksheet links to the unit', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Delete Empty')
  await createUnit(context, 'Empty Unit')

  await page.goto('/units')

  const dialog = await openDeleteDialog(page, 'Empty Unit')
  await expect(dialog).toContainText(
    'Delete “Empty Unit”? This cannot be undone.',
  )
  await expect(dialog).not.toContainText(/will have no unit/i)
})

test('shows a no-unit breadcrumb without links on the worksheet view after the unit delete', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Delete Crumb')
  const unit = await createUnit(context, 'Crumb Delete Unit')
  const worksheet = await createWorksheet(
    context,
    'Crumb Delete Worksheet',
    unit.id,
  )

  await page.goto(`/worksheets/${worksheet.id}`)
  await expect(
    page.getByRole('navigation', { name: 'Breadcrumb' }),
  ).toBeVisible()

  await deleteUnit(context, unit.id)
  await page.goto(`/worksheets/${worksheet.id}`)

  await expect(
    page.getByRole('heading', { name: 'Crumb Delete Worksheet' }),
  ).toBeVisible()
  const nav = page.getByRole('navigation', { name: 'Breadcrumb' })
  await expect(nav).toBeVisible()
  await expect(nav).toHaveText(
    /\(No Unit assigned to\)[\s\S]*Crumb Delete Worksheet/,
  )
  await expect(nav.getByRole('link')).toHaveCount(0)
})
