import { expect, test } from '@playwright/test'
import type { BrowserContext, Locator, Page } from '@playwright/test'

import { openActionsMenu, waitForHydration } from '../hydration'
import { signUp } from '../sign-up'
import { toasterList } from '../toaster'
import { ADMIN_URL, API_URL } from '../urls'
import { clickCopyWorksheet } from '../worksheet-actions'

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

// The unit detail page of one unit.
function unitUrl(unitId: string) {
  return `/units/${unitId}`
}

// The table row of one worksheet on the unit detail page.
function unitRow(page: Page, title: string) {
  return page.getByRole('table').locator('tbody tr').filter({ hasText: title })
}

// Publishes one worksheet through the API with the session of the context.
async function publishWorksheet(context: BrowserContext, worksheetId: string) {
  const res = await context.request.patch(
    `${API_URL}/api/v1/worksheets/${worksheetId}`,
    { headers: { Origin: ADMIN_URL }, data: { isPublished: true } },
  )
  expect(res.status()).toBe(200)
}

// Waits past the next second boundary, so D1 stores a new created_at value.
async function waitForNextSecond() {
  await new Promise((resolve) => setTimeout(resolve, 1100))
}

// Opens the Actions menu of one worksheet row and clicks a move item.
async function clickMoveWorksheet(
  page: Page,
  row: Locator,
  direction: 'up' | 'down',
) {
  await openActionsMenu(page, row)
  const label = direction === 'up' ? 'Move up' : 'Move down'
  const item = page
    .getByRole('menu')
    .getByRole('menuitem', { name: label, exact: true })
  await expect(item).toBeVisible()
  await waitForHydration(page, item)
  await item.click()
}

// Asserts the unit table rows in top-to-bottom order.
async function expectRowOrder(table: Locator, titles: string[]) {
  const rows = table.locator('tbody tr')
  await expect(rows).toHaveCount(titles.length)
  for (let index = 0; index < titles.length; index += 1) {
    await expect(rows.nth(index)).toContainText(titles[index])
  }
}

// Asserts the Position cell values of the unit table rows in table order.
async function expectPositions(table: Locator, positions: string[]) {
  const rows = table.locator('tbody tr')
  for (let index = 0; index < positions.length; index += 1) {
    await expect(rows.nth(index).locator('td').first()).toHaveText(
      positions[index],
    )
  }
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
    'Position',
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
  await expectRowOrder(
    table,
    worksheets.map((worksheet) => worksheet.title),
  )
  await expectPositions(table, ['1', '2'])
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
  await expect(cell).toHaveAttribute('colspan', '5')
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

  // The page shows up to 100 rows in position order, so the last
  // created worksheet stays hidden.
  const table = page.getByRole('table')
  await expect(table.locator('tbody tr')).toHaveCount(100)
  await expect(
    table.getByRole('cell', { name: 'Bulk Worksheet 001' }),
  ).toBeVisible()
  await expect(
    table.getByRole('cell', { name: 'Bulk Worksheet 101' }),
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
  for (const [index, worksheet] of worksheets.entries()) {
    const row = table.locator('tbody tr').filter({ hasText: worksheet.title })
    await expect(row.getByRole('button', { name: 'Actions' })).toBeVisible()
    await openActionsMenu(page, row)
    const menu = page.getByRole('menu')
    const expectedItems =
      index === 0
        ? ['Edit worksheet', 'Move down', 'Copy worksheet']
        : ['Edit worksheet', 'Move up', 'Copy worksheet']
    expect(await menu.getByRole('menuitem').allTextContents()).toEqual(
      expectedItems,
    )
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

test('orders unit worksheets by position when created timestamps differ', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Position Order')
  const unit = await createUnit(context, 'Position Order Unit')
  const first = await createWorksheetInUnit(context, unit.id, 'Created First')
  await waitForNextSecond()
  const second = await createWorksheetInUnit(context, unit.id, 'Created Second')

  await page.goto(unitUrl(unit.id))

  const table = page.getByRole('table')
  const secondRow = unitRow(page, second.title)
  await clickMoveWorksheet(page, secondRow, 'up')
  await expect(toasterList(page).getByText('Worksheet moved up')).toBeVisible()
  await expectRowOrder(table, [second.title, first.title])
  await expectPositions(table, ['1', '2'])
})

test('shows Move down and hides Move up on the first unit worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail First Row')
  const unit = await createUnit(context, 'First Row Unit')
  const first = await createWorksheetInUnit(
    context,
    unit.id,
    'First Row Worksheet',
  )
  await createWorksheetInUnit(context, unit.id, 'Second Row Worksheet')

  await page.goto(unitUrl(unit.id))

  const row = unitRow(page, first.title)
  await openActionsMenu(page, row)
  const menu = page.getByRole('menu')
  await expect(
    menu.getByRole('menuitem', { name: 'Move down', exact: true }),
  ).toBeVisible()
  await expect(
    menu.getByRole('menuitem', { name: 'Move up', exact: true }),
  ).toHaveCount(0)
  expect(await menu.getByRole('menuitem').allTextContents()).toEqual([
    'Edit worksheet',
    'Move down',
    'Copy worksheet',
  ])
})

test('shows Move up and hides Move down on the last unit worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Last Row')
  const unit = await createUnit(context, 'Last Row Unit')
  await createWorksheetInUnit(context, unit.id, 'First Row Worksheet')
  const last = await createWorksheetInUnit(
    context,
    unit.id,
    'Last Row Worksheet',
  )

  await page.goto(unitUrl(unit.id))

  const row = unitRow(page, last.title)
  await openActionsMenu(page, row)
  const menu = page.getByRole('menu')
  await expect(
    menu.getByRole('menuitem', { name: 'Move up', exact: true }),
  ).toBeVisible()
  await expect(
    menu.getByRole('menuitem', { name: 'Move down', exact: true }),
  ).toHaveCount(0)
  expect(await menu.getByRole('menuitem').allTextContents()).toEqual([
    'Edit worksheet',
    'Move up',
    'Copy worksheet',
  ])
})

test('hides move actions for a unit with one worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Single Row')
  const unit = await createUnit(context, 'Single Row Unit')
  const only = await createWorksheetInUnit(
    context,
    unit.id,
    'Single Row Worksheet',
  )

  await page.goto(unitUrl(unit.id))

  const table = page.getByRole('table')
  await expect(table.locator('thead th').first()).toHaveText('Position')
  const row = unitRow(page, only.title)
  await openActionsMenu(page, row)
  const menu = page.getByRole('menu')
  await expect(
    menu.getByRole('menuitem', { name: 'Move up', exact: true }),
  ).toHaveCount(0)
  await expect(
    menu.getByRole('menuitem', { name: 'Move down', exact: true }),
  ).toHaveCount(0)
  expect(await menu.getByRole('menuitem').allTextContents()).toEqual([
    'Edit worksheet',
    'Copy worksheet',
  ])
})

test('moves a worksheet down and swaps it with the next row', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Move Down')
  const unit = await createUnit(context, 'Move Down Unit')
  const first = await createWorksheetInUnit(context, unit.id, 'Move Down One')
  const second = await createWorksheetInUnit(context, unit.id, 'Move Down Two')
  const third = await createWorksheetInUnit(context, unit.id, 'Move Down Three')

  await page.goto(unitUrl(unit.id))

  const table = page.getByRole('table')
  await clickMoveWorksheet(page, unitRow(page, first.title), 'down')
  await expect(
    toasterList(page).getByText('Worksheet moved down'),
  ).toBeVisible()
  await expectRowOrder(table, [second.title, first.title, third.title])
  await expectPositions(table, ['1', '2', '3'])
})

test('moves a worksheet up and swaps it with the previous row', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Move Up')
  const unit = await createUnit(context, 'Move Up Unit')
  const first = await createWorksheetInUnit(context, unit.id, 'Move Up One')
  const second = await createWorksheetInUnit(context, unit.id, 'Move Up Two')
  const third = await createWorksheetInUnit(context, unit.id, 'Move Up Three')

  await page.goto(unitUrl(unit.id))

  const table = page.getByRole('table')
  await clickMoveWorksheet(page, unitRow(page, third.title), 'up')
  await expect(toasterList(page).getByText('Worksheet moved up')).toBeVisible()
  await expectRowOrder(table, [first.title, third.title, second.title])
  await expectPositions(table, ['1', '2', '3'])
})

test('keeps a worksheet move after a page reload', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Move Persist')
  const unit = await createUnit(context, 'Move Persist Unit')
  const first = await createWorksheetInUnit(context, unit.id, 'Persist One')
  const second = await createWorksheetInUnit(context, unit.id, 'Persist Two')

  await page.goto(unitUrl(unit.id))

  const table = page.getByRole('table')
  await clickMoveWorksheet(page, unitRow(page, first.title), 'down')
  await expect(
    toasterList(page).getByText('Worksheet moved down'),
  ).toBeVisible()
  await expectRowOrder(table, [second.title, first.title])
  await expectPositions(table, ['1', '2'])

  await page.reload()

  const reloadedTable = page.getByRole('table')
  await expectRowOrder(reloadedTable, [second.title, first.title])
  await expectPositions(reloadedTable, ['1', '2'])
})

test('shows and uses move actions on a published unit worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Published Move')
  const unit = await createUnit(context, 'Published Move Unit')
  const first = await createWorksheetInUnit(context, unit.id, 'Published One')
  const published = await createWorksheetInUnit(
    context,
    unit.id,
    'Published Two',
  )
  const third = await createWorksheetInUnit(context, unit.id, 'Published Three')
  await publishWorksheet(context, published.id)

  await page.goto(unitUrl(unit.id))

  const table = page.getByRole('table')
  const row = unitRow(page, published.title)
  await openActionsMenu(page, row)
  const menu = page.getByRole('menu')
  await expect(
    menu.getByRole('menuitem', { name: 'Move up', exact: true }),
  ).toBeVisible()
  await expect(
    menu.getByRole('menuitem', { name: 'Move down', exact: true }),
  ).toBeVisible()
  expect(await menu.getByRole('menuitem').allTextContents()).toEqual([
    'Edit worksheet',
    'Move up',
    'Move down',
    'Copy worksheet',
  ])
  const moveUp = menu.getByRole('menuitem', { name: 'Move up', exact: true })
  await waitForHydration(page, moveUp)
  await moveUp.click()
  await expect(toasterList(page).getByText('Worksheet moved up')).toBeVisible()
  await expectRowOrder(table, [published.title, first.title, third.title])
  await expectPositions(table, ['1', '2', '3'])

  await clickMoveWorksheet(page, unitRow(page, published.title), 'down')
  await expect(
    toasterList(page).getByText('Worksheet moved down'),
  ).toBeVisible()
  await expectRowOrder(table, [first.title, published.title, third.title])
  await expectPositions(table, ['1', '2', '3'])
})

test('shows the API error toast and keeps the order when a move fails', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Move Failure')
  const unit = await createUnit(context, 'Move Failure Unit')
  const first = await createWorksheetInUnit(
    context,
    unit.id,
    'Failure Worksheet One',
  )
  const second = await createWorksheetInUnit(
    context,
    unit.id,
    'Failure Worksheet Two',
  )

  await page.goto(unitUrl(unit.id))

  const table = page.getByRole('table')
  const row = unitRow(page, first.title)
  await openActionsMenu(page, row)
  await expect(
    page.getByRole('menuitem', { name: 'Move down', exact: true }),
  ).toBeVisible()
  await row.getByRole('button', { name: 'Actions' }).click()
  await expect(page.getByRole('menu')).toBeHidden()

  // Move the row down through the API, so a stale Move down now fails.
  const res = await context.request.patch(
    `${API_URL}/api/v1/worksheets/${first.id}/move`,
    { headers: { Origin: ADMIN_URL }, data: { direction: 'down' } },
  )
  expect(res.status()).toBe(200)

  await clickMoveWorksheet(page, row, 'down')
  await expect(
    toasterList(page).getByText('Worksheet is already at the bottom'),
  ).toBeVisible()
  await expectRowOrder(table, [first.title, second.title])
  await expectPositions(table, ['1', '2'])
})

test('hides move actions on worksheets index rows', async ({
  context,
  page,
}) => {
  await signUp(context, 'Worksheets Index No Move')
  const unit = await createUnit(context, 'Index No Move Unit')
  const first = await createWorksheetInUnit(
    context,
    unit.id,
    'Index No Move One',
  )
  await createWorksheetInUnit(context, unit.id, 'Index No Move Two')

  // The unit page has move actions, so the index check below proves
  // the index hides them.
  await page.goto(unitUrl(unit.id))
  const unitRowWithMove = unitRow(page, first.title)
  await openActionsMenu(page, unitRowWithMove)
  await expect(
    page.getByRole('menuitem', { name: 'Move down', exact: true }),
  ).toBeVisible()
  await unitRowWithMove.getByRole('button', { name: 'Actions' }).click()
  await expect(page.getByRole('menu')).toBeHidden()

  await page.goto('/worksheets')

  const rows = page.getByRole('table').locator('tbody tr')
  await expect(rows).toHaveCount(2)
  for (let index = 0; index < 2; index += 1) {
    const row = rows.nth(index)
    await openActionsMenu(page, row)
    const menu = page.getByRole('menu')
    await expect(
      menu.getByRole('menuitem', { name: 'Move up', exact: true }),
    ).toHaveCount(0)
    await expect(
      menu.getByRole('menuitem', { name: 'Move down', exact: true }),
    ).toHaveCount(0)
    expect(await menu.getByRole('menuitem').allTextContents()).toEqual([
      'Edit worksheet',
      'Copy worksheet',
      'Add question',
    ])
    // Close the menu, so it does not overlap the next row.
    await row.getByRole('button', { name: 'Actions' }).click()
  }
})

test('copies a worksheet in the same unit and shows the copy at the end', async ({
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
  await expectPositions(table, ['1', '2', '3'])
  const lastRow = rows.nth(2)
  await expect(lastRow).toContainText('Copy of Unit Copy Source')
  const link = lastRow.getByRole('link', { name: 'Copy of Unit Copy Source' })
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
