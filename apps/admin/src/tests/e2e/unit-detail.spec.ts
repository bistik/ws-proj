import { expect, test } from '@playwright/test'
import type { BrowserContext, Locator, Page } from '@playwright/test'

import { openActionsMenu, waitForHydration } from '../hydration'
import { signUp } from '../sign-up'
import { toasterList } from '../toaster'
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

// Creates one worksheet in a unit through the API with the session of
// the context. Returns the created row so a test can use the id.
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
  return (await res.json()) as { id: string; title: string }
}

// Creates one worksheet without a unit through the API with the
// session of the context.
async function createWorksheetWithoutUnit(
  context: BrowserContext,
  title: string,
) {
  const res = await context.request.post(`${API_URL}/api/v1/worksheets`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
}

// Opens the Actions menu of one worksheet row and selects the copy item.
async function clickCopyWorksheet(page: Page, row: Locator) {
  await openActionsMenu(page, row)
  const copyItem = page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Copy worksheet', exact: true })
  await expect(copyItem).toBeVisible()
  await waitForHydration(page, copyItem)
  await copyItem.click()
}

// The unit detail page of one unit.
function unitUrl(unitId: string) {
  return `/units/${unitId}`
}

test('shows the unit title and the worksheets of the unit', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail User')
  const unit = await createUnit(context, 'Algebra Unit')
  const worksheets = [
    await createWorksheetInUnit(context, unit.id, 'Unit Worksheet One'),
    await createWorksheetInUnit(context, unit.id, 'Unit Worksheet Two'),
  ]
  // A worksheet outside the unit must not show on the unit page.
  await createWorksheetWithoutUnit(context, 'Loose Worksheet')

  await page.goto(unitUrl(unit.id))

  await expect(
    page.getByRole('heading', { name: 'Algebra Unit' }),
  ).toBeVisible()

  const table = page.getByRole('table')
  await expect(table).toBeVisible()
  await expect(table.locator('thead th')).toHaveText([
    'Title',
    'Is Published?',
    'Created',
    'Actions',
  ])
  for (const worksheet of worksheets) {
    const row = table.locator('tbody tr').filter({ hasText: worksheet.title })
    await expect(row).toBeVisible()
    const link = row.getByRole('link', { name: worksheet.title })
    await expect(link).toHaveAttribute('href', `/worksheets/${worksheet.id}`)
  }
  await expect(
    table.locator('tbody tr').filter({ hasText: 'Loose Worksheet' }),
  ).toHaveCount(0)
})

test('shows the empty state for a unit without worksheets', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Empty')
  const unit = await createUnit(context, 'Empty Unit')

  await page.goto(unitUrl(unit.id))

  const cell = page.getByRole('table').locator('tbody td')
  await expect(cell).toHaveText('No worksheets in this unit yet.')
  await expect(cell).toHaveAttribute('colspan', '4')
})

test('shows a hint when the unit has more worksheets than the page shows', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail More')
  const unit = await createUnit(context, 'Many Unit')

  // The page shows up to 100 rows. 101 worksheets leave one hidden.
  for (let index = 1; index <= 101; index += 1) {
    await createWorksheetInUnit(
      context,
      unit.id,
      `Bulk Worksheet ${String(index).padStart(3, '0')}`,
    )
  }

  await page.goto(unitUrl(unit.id))

  // The list is newest first, so the oldest worksheet stays hidden.
  const table = page.getByRole('table')
  await expect(table.locator('tbody tr')).toHaveCount(100)
  await expect(
    table.getByRole('cell', { name: 'Bulk Worksheet 001' }),
  ).toHaveCount(0)
  await expect(page.getByText('And 1 more worksheet.')).toBeVisible()
})

test('shows a not-found state for an unknown unit', async ({
  context,
  page,
}) => {
  // The name must not contain the words of the assertion below. The
  // navbar shows the name in the DOM, so it would add a second match.
  await signUp(context, 'Unit Detail Unknown')

  await page.goto(unitUrl(crypto.randomUUID()))

  // The router fallback also prints Not Found, so the heading proves
  // the page state and not the generic fallback.
  await expect(
    page.getByRole('heading', { name: 'Unit not found' }),
  ).toBeVisible()
})

test('shows an actions menu button on each worksheet row', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Row Actions')
  const unit = await createUnit(context, 'Actions Unit')
  const worksheets = [
    await createWorksheetInUnit(context, unit.id, 'Actions Worksheet One'),
    await createWorksheetInUnit(context, unit.id, 'Actions Worksheet Two'),
  ]

  await page.goto(unitUrl(unit.id))

  const table = page.getByRole('table')
  for (const worksheet of worksheets) {
    const row = table.locator('tbody tr').filter({ hasText: worksheet.title })
    await expect(row.getByRole('button', { name: 'Actions' })).toBeVisible()
  }
})

test('aligns the row actions dropdown to the left in the actions cell', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Actions Align')
  const unit = await createUnit(context, 'Align Actions Unit')
  await createWorksheetInUnit(context, unit.id, 'Align Actions Worksheet')

  await page.goto(unitUrl(unit.id))

  const row = page
    .getByRole('table')
    .locator('tbody tr')
    .filter({ hasText: 'Align Actions Worksheet' })
  const cell = row.locator('td').last()
  const button = cell.getByRole('button', { name: 'Actions' })
  await expect(button).toBeVisible()
  const cellBox = await cell.boundingBox()
  const buttonBox = await button.boundingBox()
  if (cellBox === null || buttonBox === null) {
    throw new Error('the actions cell or button has no bounding box')
  }
  // The cell has px-4 padding (16px), so a left-aligned button starts
  // near the cell left edge. A right-aligned one sits at the far side.
  expect(buttonBox.x - cellBox.x).toBeLessThan(32)
})

test('links the edit worksheet action to the row edit page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Edit Action')
  const unit = await createUnit(context, 'Edit Action Unit')
  const worksheets = [
    await createWorksheetInUnit(context, unit.id, 'Edit Action One'),
    await createWorksheetInUnit(context, unit.id, 'Edit Action Two'),
  ]

  await page.goto(unitUrl(unit.id))

  const table = page.getByRole('table')
  for (const worksheet of worksheets) {
    const row = table.locator('tbody tr').filter({ hasText: worksheet.title })
    await expect(row.getByRole('button', { name: 'Actions' })).toBeVisible()
    await openActionsMenu(page, row)
    const menu = page.getByRole('menu')
    await expect(menu.getByRole('menuitem')).toHaveCount(2)
    const link = menu.getByRole('menuitem', { name: 'Edit worksheet' })
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute(
      'href',
      `/worksheets/${worksheet.id}/edit`,
    )
    // Close the menu, so it does not overlap the next row.
    await row.getByRole('button', { name: 'Actions' }).click()
  }
})

test('links each unit title on the listing to the unit detail page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Listing')
  const unit = await createUnit(context, 'Listing Unit')

  await page.goto('/units')

  const cell = page
    .getByRole('table')
    .getByRole('cell', { name: 'Listing Unit' })
  await expect(cell).toBeVisible()
  const link = cell.getByRole('link', { name: 'Listing Unit' })
  await expect(link).toHaveAttribute('href', unitUrl(unit.id))
})

test('copies a worksheet in the same unit and shows the copy at the top', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Copy')
  const unit = await createUnit(context, 'Copy Unit')
  const source = await createWorksheetInUnit(
    context,
    unit.id,
    'Unit Copy Source',
  )
  await createWorksheetInUnit(context, unit.id, 'Newer Unit Worksheet')

  await page.goto(unitUrl(unit.id))

  const table = page.getByRole('table')
  const row = table.locator('tbody tr').filter({ hasText: source.title })
  await clickCopyWorksheet(page, row)

  await expect(toasterList(page).getByText('Worksheet copied')).toBeVisible()
  const rows = table.locator('tbody tr')
  await expect(rows).toHaveCount(3)
  const firstRow = rows.nth(0)
  await expect(firstRow).toContainText('Copy of Unit Copy Source')
  const link = firstRow.getByRole('link', { name: 'Copy of Unit Copy Source' })
  const href = await link.getAttribute('href')
  if (href === null) {
    throw new Error('the copied worksheet link has no href')
  }
  const copyId = href.split('/').pop()
  if (!copyId) {
    throw new Error('the copied worksheet link has no id')
  }
  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${copyId}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const copy = (await res.json()) as { unitId: string | null }
  expect(copy.unitId).toBe(unit.id)
})

test('shows an edit unit link above the worksheets table', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Edit Link')
  const unit = await createUnit(context, 'Edit Link Unit')

  await page.goto(unitUrl(unit.id))

  const link = page.getByRole('link', { name: 'Edit unit' })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', `/units/${unit.id}/edit`)
  const table = page.getByRole('table')
  await expect(table).toBeVisible()
  const linkBox = await link.boundingBox()
  if (linkBox === null) {
    throw new Error('the edit unit link has no bounding box')
  }
  const tableBox = await table.boundingBox()
  if (tableBox === null) {
    throw new Error('the worksheets table has no bounding box')
  }
  expect(linkBox.y + linkBox.height).toBeLessThan(tableBox.y)
})
