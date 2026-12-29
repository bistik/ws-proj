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

// Publishes one worksheet through the API with the session of the
// context.
async function publishWorksheet(context: BrowserContext, worksheetId: string) {
  const res = await context.request.patch(
    `${API_URL}/api/v1/worksheets/${worksheetId}`,
    {
      headers: { Origin: ADMIN_URL },
      data: { isPublished: true },
    },
  )
  expect(res.status()).toBe(200)
}

// Deletes one worksheet through the API with the session of the
// context.
async function deleteWorksheet(context: BrowserContext, worksheetId: string) {
  const res = await context.request.delete(
    `${API_URL}/api/v1/worksheets/${worksheetId}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(204)
}

// Moves one worksheet one step through the API with the session of
// the context.
async function moveWorksheet(
  context: BrowserContext,
  worksheetId: string,
  direction: 'up' | 'down',
) {
  const res = await context.request.patch(
    `${API_URL}/api/v1/worksheets/${worksheetId}/move`,
    {
      headers: { Origin: ADMIN_URL },
      data: { direction },
    },
  )
  expect(res.status()).toBe(200)
}

// The unit detail page of one unit.
function unitUrl(unitId: string) {
  return `/units/${unitId}`
}

// The table row of one worksheet on the unit detail page.
function worksheetRow(page: Page, title: string) {
  return page.getByRole('table').locator('tbody tr').filter({ hasText: title })
}

// Opens the Actions menu of one worksheet row and selects a move item.
async function clickMoveWorksheet(
  page: Page,
  row: Locator,
  label: 'Move up' | 'Move down',
) {
  await openActionsMenu(page, row)
  const item = page
    .getByRole('menu')
    .getByRole('menuitem', { name: label, exact: true })
  await expect(item).toBeVisible()
  await waitForHydration(page, item)
  await item.click()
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
  const rows = table.locator('tbody tr')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('Unit Worksheet One')
  await expect(rows.nth(0).locator('td').nth(0)).toHaveText('1')
  await expect(rows.nth(1)).toContainText('Unit Worksheet Two')
  await expect(rows.nth(1).locator('td').nth(0)).toHaveText('2')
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

  // The list is in position order, so the newest worksheet stays hidden.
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
    await expect(menu.getByRole('menuitem')).toHaveText(
      index === 0
        ? ['Edit worksheet', 'Move down', 'Copy worksheet']
        : ['Edit worksheet', 'Move up', 'Copy worksheet'],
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

test('orders unit worksheets by position when created timestamps differ', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Position Order')
  const unit = await createUnit(context, 'Position Order Unit')
  const first = await createWorksheetInUnit(context, unit.id, 'Position First')
  const second = await createWorksheetInUnit(
    context,
    unit.id,
    'Position Second',
  )
  const third = await createWorksheetInUnit(context, unit.id, 'Position Third')
  // Move the first worksheet down, so positions are second, first,
  // third while the created order is third, second, first.
  await moveWorksheet(context, first.id, 'down')

  await page.goto(unitUrl(unit.id))

  const rows = page.getByRole('table').locator('tbody tr')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0)).toContainText(second.title)
  await expect(rows.nth(0).locator('td').nth(0)).toHaveText('1')
  await expect(rows.nth(1)).toContainText(first.title)
  await expect(rows.nth(1).locator('td').nth(0)).toHaveText('2')
  await expect(rows.nth(2)).toContainText(third.title)
  await expect(rows.nth(2).locator('td').nth(0)).toHaveText('3')
})

test('shows Move down and hides Move up on the first unit worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Move First Row')
  const unit = await createUnit(context, 'Move First Unit')
  const first = await createWorksheetInUnit(
    context,
    unit.id,
    'Move First Worksheet',
  )
  await createWorksheetInUnit(context, unit.id, 'Move Second Worksheet')

  await page.goto(unitUrl(unit.id))
  await openActionsMenu(page, worksheetRow(page, first.title))
  const menu = page.getByRole('menu')
  await expect(
    menu.getByRole('menuitem', { name: 'Move down', exact: true }),
  ).toBeVisible()
  await expect(
    menu.getByRole('menuitem', { name: 'Move up', exact: true }),
  ).toHaveCount(0)
})

test('shows Move up and hides Move down on the last unit worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Move Last Row')
  const unit = await createUnit(context, 'Move Last Unit')
  await createWorksheetInUnit(context, unit.id, 'Move Last First Worksheet')
  const last = await createWorksheetInUnit(
    context,
    unit.id,
    'Move Last Second Worksheet',
  )

  await page.goto(unitUrl(unit.id))
  await openActionsMenu(page, worksheetRow(page, last.title))
  const menu = page.getByRole('menu')
  await expect(
    menu.getByRole('menuitem', { name: 'Move up', exact: true }),
  ).toBeVisible()
  await expect(
    menu.getByRole('menuitem', { name: 'Move down', exact: true }),
  ).toHaveCount(0)
})

test('hides move actions for a unit with one worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Move Single')
  const unit = await createUnit(context, 'Move Single Unit')
  const first = await createWorksheetInUnit(
    context,
    unit.id,
    'Move Single First Worksheet',
  )
  const second = await createWorksheetInUnit(
    context,
    unit.id,
    'Move Single Second Worksheet',
  )

  // Two worksheets show the move actions, so the next step proves the
  // single-worksheet state hides both.
  await page.goto(unitUrl(unit.id))
  const firstRow = worksheetRow(page, first.title)
  await openActionsMenu(page, firstRow)
  await expect(
    page
      .getByRole('menu')
      .getByRole('menuitem', { name: 'Move down', exact: true }),
  ).toBeVisible()

  await deleteWorksheet(context, second.id)
  await page.goto(unitUrl(unit.id))
  const row = worksheetRow(page, first.title)
  await openActionsMenu(page, row)
  const menu = page.getByRole('menu')
  await expect(
    menu.getByRole('menuitem', { name: 'Move up', exact: true }),
  ).toHaveCount(0)
  await expect(
    menu.getByRole('menuitem', { name: 'Move down', exact: true }),
  ).toHaveCount(0)
})

test('moves a worksheet down and swaps it with the next row', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Move Down')
  const unit = await createUnit(context, 'Move Down Unit')
  const first = await createWorksheetInUnit(
    context,
    unit.id,
    'Move Down First Worksheet',
  )
  const second = await createWorksheetInUnit(
    context,
    unit.id,
    'Move Down Second Worksheet',
  )
  const third = await createWorksheetInUnit(
    context,
    unit.id,
    'Move Down Third Worksheet',
  )

  await page.goto(unitUrl(unit.id))
  await clickMoveWorksheet(page, worksheetRow(page, first.title), 'Move down')

  await expect(
    toasterList(page).getByText('Worksheet moved down'),
  ).toBeVisible()
  const rows = page.getByRole('table').locator('tbody tr')
  await expect(rows.nth(0)).toContainText(second.title)
  await expect(rows.nth(0).locator('td').nth(0)).toHaveText('1')
  await expect(rows.nth(1)).toContainText(first.title)
  await expect(rows.nth(1).locator('td').nth(0)).toHaveText('2')
  await expect(rows.nth(2)).toContainText(third.title)
  await expect(rows.nth(2).locator('td').nth(0)).toHaveText('3')
})

test('moves a worksheet up and swaps it with the previous row', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Move Up')
  const unit = await createUnit(context, 'Move Up Unit')
  const first = await createWorksheetInUnit(
    context,
    unit.id,
    'Move Up First Worksheet',
  )
  const second = await createWorksheetInUnit(
    context,
    unit.id,
    'Move Up Second Worksheet',
  )
  const third = await createWorksheetInUnit(
    context,
    unit.id,
    'Move Up Third Worksheet',
  )

  await page.goto(unitUrl(unit.id))
  await clickMoveWorksheet(page, worksheetRow(page, third.title), 'Move up')

  await expect(toasterList(page).getByText('Worksheet moved up')).toBeVisible()
  const rows = page.getByRole('table').locator('tbody tr')
  await expect(rows.nth(0)).toContainText(first.title)
  await expect(rows.nth(0).locator('td').nth(0)).toHaveText('1')
  await expect(rows.nth(1)).toContainText(third.title)
  await expect(rows.nth(1).locator('td').nth(0)).toHaveText('2')
  await expect(rows.nth(2)).toContainText(second.title)
  await expect(rows.nth(2).locator('td').nth(0)).toHaveText('3')
})

test('keeps a worksheet move after a page reload', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Move Reload')
  const unit = await createUnit(context, 'Move Reload Unit')
  const first = await createWorksheetInUnit(
    context,
    unit.id,
    'Reload First Worksheet',
  )
  const second = await createWorksheetInUnit(
    context,
    unit.id,
    'Reload Second Worksheet',
  )

  await page.goto(unitUrl(unit.id))
  await clickMoveWorksheet(page, worksheetRow(page, first.title), 'Move down')
  await expect(
    toasterList(page).getByText('Worksheet moved down'),
  ).toBeVisible()
  const rows = page.getByRole('table').locator('tbody tr')
  await expect(rows.nth(0)).toContainText(second.title)

  await page.reload()

  const reloadedRows = page.getByRole('table').locator('tbody tr')
  await expect(reloadedRows.nth(0)).toContainText(second.title)
  await expect(reloadedRows.nth(0).locator('td').nth(0)).toHaveText('1')
  await expect(reloadedRows.nth(1)).toContainText(first.title)
  await expect(reloadedRows.nth(1).locator('td').nth(0)).toHaveText('2')
})

test('shows and uses move actions on a published unit worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Move Published')
  const unit = await createUnit(context, 'Move Published Unit')
  const first = await createWorksheetInUnit(
    context,
    unit.id,
    'Published First Worksheet',
  )
  const middle = await createWorksheetInUnit(
    context,
    unit.id,
    'Published Middle Worksheet',
  )
  const last = await createWorksheetInUnit(
    context,
    unit.id,
    'Published Last Worksheet',
  )
  await publishWorksheet(context, middle.id)

  await page.goto(unitUrl(unit.id))
  await openActionsMenu(page, worksheetRow(page, middle.title))
  const menu = page.getByRole('menu')
  const moveUp = menu.getByRole('menuitem', { name: 'Move up', exact: true })
  const moveDown = menu.getByRole('menuitem', {
    name: 'Move down',
    exact: true,
  })
  await expect(moveUp).toBeVisible()
  await expect(moveDown).toBeVisible()
  await waitForHydration(page, moveDown)
  await moveDown.click()

  await expect(
    toasterList(page).getByText('Worksheet moved down'),
  ).toBeVisible()
  const movedRow = worksheetRow(page, middle.title)
  await clickMoveWorksheet(page, movedRow, 'Move up')

  await expect(toasterList(page).getByText('Worksheet moved up')).toBeVisible()
  const rows = page.getByRole('table').locator('tbody tr')
  await expect(rows.nth(0)).toContainText(first.title)
  await expect(rows.nth(1)).toContainText(middle.title)
  await expect(rows.nth(2)).toContainText(last.title)
})

test('shows the API error toast and keeps the order when a move fails', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Move API Failure')
  const unit = await createUnit(context, 'Move API Failure Unit')
  const first = await createWorksheetInUnit(
    context,
    unit.id,
    'Failure First Worksheet',
  )
  const second = await createWorksheetInUnit(
    context,
    unit.id,
    'Failure Second Worksheet',
  )

  await page.goto(unitUrl(unit.id))
  // Delete the adjacent worksheet after the page loads. The stale
  // menu item still shows, and the API rejects the move.
  await deleteWorksheet(context, second.id)
  await clickMoveWorksheet(page, worksheetRow(page, first.title), 'Move down')

  await expect(
    toasterList(page).getByText('Worksheet is already at the bottom'),
  ).toBeVisible()
  const rows = page.getByRole('table').locator('tbody tr')
  await expect(rows.nth(0)).toContainText(first.title)
  await expect(rows.nth(1)).toContainText(second.title)
})

test('hides move actions on worksheets index rows', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Index Move')
  const unit = await createUnit(context, 'Index Move Unit')
  const first = await createWorksheetInUnit(
    context,
    unit.id,
    'Index Move First Worksheet',
  )
  await createWorksheetInUnit(context, unit.id, 'Index Move Second Worksheet')

  // The unit page shows a move action, so the index check is meaningful.
  await page.goto(unitUrl(unit.id))
  await openActionsMenu(page, worksheetRow(page, first.title))
  await expect(
    page
      .getByRole('menu')
      .getByRole('menuitem', { name: 'Move down', exact: true }),
  ).toBeVisible()

  await page.goto('/worksheets')
  await openActionsMenu(page, worksheetRow(page, first.title))
  const menu = page.getByRole('menu')
  await expect(
    menu.getByRole('menuitem', { name: 'Move up', exact: true }),
  ).toHaveCount(0)
  await expect(
    menu.getByRole('menuitem', { name: 'Move down', exact: true }),
  ).toHaveCount(0)
})

test('disables both move items while the move request is in flight', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Move Pending')
  const unit = await createUnit(context, 'Move Pending Unit')
  await createWorksheetInUnit(context, unit.id, 'Pending First Worksheet')
  const middle = await createWorksheetInUnit(
    context,
    unit.id,
    'Pending Middle Worksheet',
  )
  await createWorksheetInUnit(context, unit.id, 'Pending Last Worksheet')

  await page.goto(unitUrl(unit.id))

  // Hold the server function POST, so the test can check the pending
  // state before the request answers.
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/_serverFn/**', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue()
      return
    }
    await gate
    await route.continue()
  })

  const row = worksheetRow(page, middle.title)
  await clickMoveWorksheet(page, row, 'Move up')

  const menu = page.getByRole('menu')
  if (!(await menu.isVisible())) {
    await openActionsMenu(page, row)
  }
  const moveUp = menu.getByRole('menuitem', { name: 'Move up', exact: true })
  const moveDown = menu.getByRole('menuitem', {
    name: 'Move down',
    exact: true,
  })
  await expect(moveUp).toBeVisible()
  await expect(moveUp).toBeDisabled()
  await expect(moveDown).toBeVisible()
  await expect(moveDown).toBeDisabled()

  release()

  await expect(toasterList(page).getByText('Worksheet moved up')).toBeVisible()
  const rows = page.getByRole('table').locator('tbody tr')
  await expect(rows.nth(0)).toContainText(middle.title)
})

test('shows the retry toast and keeps the order when a move cannot send', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Detail Move Offline')
  const unit = await createUnit(context, 'Move Offline Unit')
  const first = await createWorksheetInUnit(
    context,
    unit.id,
    'Offline First Worksheet',
  )
  const second = await createWorksheetInUnit(
    context,
    unit.id,
    'Offline Second Worksheet',
  )

  await page.goto(unitUrl(unit.id))
  await page.route('**/_serverFn/**', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue()
      return
    }
    await route.abort('connectionfailed')
  })

  await clickMoveWorksheet(page, worksheetRow(page, second.title), 'Move up')

  await expect(
    toasterList(page).getByText('Move worksheet failed. Try again.'),
  ).toBeVisible()
  const rows = page.getByRole('table').locator('tbody tr')
  await expect(rows.nth(0)).toContainText(first.title)
  await expect(rows.nth(0).locator('td').nth(0)).toHaveText('1')
  await expect(rows.nth(1)).toContainText(second.title)
  await expect(rows.nth(1).locator('td').nth(0)).toHaveText('2')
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
