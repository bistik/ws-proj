import { expect, test } from '@playwright/test'
import type { BrowserContext, Locator, Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { openActionsMenu, waitForHydration } from '../hydration'
import { toasterList } from '../toaster'
import { ADMIN_URL, API_URL } from '../urls'

// Creates a worksheet through the API with the session of the context.
// Returns the created row so a test can use the id.
async function createWorksheet(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/worksheets`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; title: string }
}

// Soft deletes one worksheet through the API, like the delete action
// will do later.
async function deleteWorksheet(context: BrowserContext, id: string) {
  const res = await context.request.delete(
    `${API_URL}/api/v1/worksheets/${id}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(204)
}

// Publishes one worksheet through the API with the session of the
// context, so a test can check the publish column.
async function publishWorksheet(context: BrowserContext, id: string) {
  const res = await context.request.patch(
    `${API_URL}/api/v1/worksheets/${id}`,
    { headers: { Origin: ADMIN_URL }, data: { isPublished: true } },
  )
  expect(res.status()).toBe(200)
}

// Creates one short text question through the API with the session of
// the context. Returns the created row so a test can use the id.
async function createQuestion(
  context: BrowserContext,
  worksheetId: string,
  position: number,
  promptText: string,
) {
  const res = await context.request.post(
    `${API_URL}/api/v1/worksheets/${worksheetId}/questions`,
    {
      headers: { Origin: ADMIN_URL },
      data: {
        position,
        questionType: 'short_text',
        promptText,
        answerSlots: [{ slotIndex: 1 }],
      },
    },
  )
  expect(res.status()).toBe(201)
  const question = (await res.json()) as { id: string; position: number }
  return { ...question, prompt: promptText }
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

test('lists the worksheets of the user in a table', async ({
  context,
  page,
}) => {
  await signUp(context, 'List User')
  await createWorksheet(context, 'Algebra Basics')
  await createWorksheet(context, 'Geometry Warmups')

  await page.goto('/worksheets')

  const table = page.getByRole('table')
  await expect(table).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /title/i }),
  ).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /created/i }),
  ).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /is published/i }),
  ).toBeVisible()
  await expect(
    table.getByRole('cell', { name: 'Algebra Basics' }),
  ).toBeVisible()
  await expect(
    table.getByRole('cell', { name: 'Geometry Warmups' }),
  ).toBeVisible()
})

test('shows the publish state of each row as Yes or No', async ({
  context,
  page,
}) => {
  await signUp(context, 'Publish Column User')
  const published = await createWorksheet(context, 'Published Row')
  await createWorksheet(context, 'Draft Row')
  await publishWorksheet(context, published.id)

  await page.goto('/worksheets')

  const table = page.getByRole('table')
  const publishedRow = table.getByRole('row', { name: /published row/i })
  const draftRow = table.getByRole('row', { name: /draft row/i })
  await expect(publishedRow.getByRole('cell', { name: 'Yes' })).toBeVisible()
  await expect(draftRow.getByRole('cell', { name: 'No' })).toBeVisible()
})

test('hides a soft-deleted worksheet from the table', async ({
  context,
  page,
}) => {
  await signUp(context, 'Delete User')
  const kept = await createWorksheet(context, 'Kept Worksheet')
  const deleted = await createWorksheet(context, 'Deleted Worksheet')
  await deleteWorksheet(context, deleted.id)

  await page.goto('/worksheets')

  const table = page.getByRole('table')
  await expect(table.getByRole('cell', { name: kept.title })).toBeVisible()
  await expect(
    table.getByRole('cell', { name: 'Deleted Worksheet' }),
  ).toBeHidden()
})

test('shows only the worksheets of the signed-in user', async ({
  browser,
  page,
}) => {
  // The page belongs to the test context. The second user lives in a
  // separate context, so the two sessions never share cookies.
  const otherContext = await browser.newContext()
  await signUp(page.context(), 'Owner User')
  await createWorksheet(page.context(), 'Owned Worksheet')
  await signUp(otherContext, 'Other User')
  await createWorksheet(otherContext, 'Foreign Worksheet')
  await otherContext.close()

  await page.goto('/worksheets')

  const table = page.getByRole('table')
  await expect(
    table.getByRole('cell', { name: 'Owned Worksheet' }),
  ).toBeVisible()
  await expect(
    table.getByRole('cell', { name: 'Foreign Worksheet' }),
  ).toBeHidden()
})

test('shows more than 10 worksheets and the total in the header', async ({
  context,
  page,
}) => {
  await signUp(context, 'Page User')
  for (let index = 1; index <= 11; index += 1) {
    await createWorksheet(
      context,
      `Page Worksheet ${String(index).padStart(2, '0')}`,
    )
  }

  await page.goto('/worksheets')

  const table = page.getByRole('table')
  // The default API page size is 10. The oldest worksheet proves the
  // page does not silently truncate the list.
  await expect(
    table.getByRole('cell', { name: 'Page Worksheet 01' }),
  ).toBeVisible()
  await expect(table.locator('tbody tr')).toHaveCount(11)
  await expect(
    page.getByRole('heading', { name: 'Worksheets (11)' }),
  ).toBeVisible()
})

test('shows a create worksheet action above the table', async ({
  context,
  page,
}) => {
  await signUp(context, 'Create User')

  await page.goto('/worksheets')

  const createAction = page
    .getByRole('link', { name: /create.*worksheet/i })
    .or(page.getByRole('button', { name: /create.*worksheet/i }))
  await expect(createAction.first()).toBeVisible()
  await expect(page.getByRole('table')).toBeVisible()
})

test('hides the add question link in the menu of a published worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Published Menu User')
  const worksheet = await createWorksheet(context, 'Published Menu Worksheet')
  await publishWorksheet(context, worksheet.id)

  await page.goto('/worksheets')

  const row = page.getByRole('row', { name: /published menu worksheet/i })
  await openActionsMenu(page, row)

  const menu = page.getByRole('menu')
  await expect(menu.getByText('Edit worksheet')).toBeVisible()
  await expect(menu.getByText('Add question')).toBeHidden()
})

test('opens a row menu with edit and add question links', async ({
  context,
  page,
}) => {
  await signUp(context, 'Menu User')
  const worksheet = await createWorksheet(context, 'Menu Worksheet')

  await page.goto('/worksheets')

  const row = page.getByRole('row', { name: new RegExp(worksheet.title, 'i') })
  await openActionsMenu(page, row)

  const menu = page.getByRole('menu')
  await expect(menu.getByText('Edit worksheet')).toBeVisible()
  await expect(menu.getByText('Add question')).toBeVisible()
})

test('shows a copy worksheet action after edit worksheet in each row menu', async ({
  context,
  page,
}) => {
  await signUp(context, 'Copy Menu User')
  const worksheets = [
    await createWorksheet(context, 'Copy Menu One'),
    await createWorksheet(context, 'Copy Menu Two'),
  ]

  await page.goto('/worksheets')

  const table = page.getByRole('table')
  for (const worksheet of worksheets) {
    const row = table.locator('tbody tr').filter({ hasText: worksheet.title })
    await openActionsMenu(page, row)
    const items = page.getByRole('menu').getByRole('menuitem')
    await expect(items.nth(0)).toHaveText('Edit worksheet')
    await expect(items.nth(1)).toHaveText('Copy worksheet')
    await expect(items.nth(2)).toHaveText('Add question')
    // Close the menu, so it does not overlap the next row.
    await row.getByRole('button', { name: 'Actions' }).click()
  }
})

test('creates a draft copy at the top of the list after a copy', async ({
  context,
  page,
}) => {
  await signUp(context, 'Copy Row User')
  const source = await createWorksheet(context, 'Algebra Source')
  await createWorksheet(context, 'Geometry Warmups')

  await page.goto('/worksheets')

  const table = page.getByRole('table')
  const sourceRow = table.locator('tbody tr').filter({ hasText: source.title })
  await clickCopyWorksheet(page, sourceRow)

  await expect(toasterList(page).getByText('Worksheet copied')).toBeVisible()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await expect(table.locator('tbody tr')).toHaveCount(3)
  const firstRow = table.locator('tbody tr').nth(0)
  await expect(firstRow).toContainText('Copy of Algebra Source')
  await expect(
    firstRow.getByRole('cell', { name: 'No', exact: true }),
  ).toBeVisible()
})

test('copies the source questions into the new worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Copy Questions User')
  const source = await createWorksheet(context, 'Copy Questions Source')
  await createQuestion(context, source.id, 1, 'Copied Prompt One')
  await createQuestion(context, source.id, 2, 'Copied Prompt Two')

  await page.goto('/worksheets')

  const table = page.getByRole('table')
  const sourceRow = table.locator('tbody tr').filter({ hasText: source.title })
  await clickCopyWorksheet(page, sourceRow)

  const copyRow = table
    .locator('tbody tr')
    .filter({ hasText: 'Copy of Copy Questions Source' })
  await expect(copyRow).toBeVisible()
  await copyRow
    .getByRole('link', { name: 'Copy of Copy Questions Source' })
    .click()

  await expect(page).toHaveURL(/\/worksheets\/[^/]+$/)
  await expect(
    page.getByRole('heading', { name: 'Copy of Copy Questions Source' }),
  ).toBeVisible()
  const questionTable = page.getByRole('table')
  await expect(questionTable.locator('tbody tr')).toHaveCount(2)
  await expect(questionTable.locator('tbody tr').nth(0)).toContainText(
    'Copied Prompt One',
  )
  await expect(questionTable.locator('tbody tr').nth(1)).toContainText(
    'Copied Prompt Two',
  )
})

test('copies a published worksheet into a draft and keeps the source published', async ({
  context,
  page,
}) => {
  await signUp(context, 'Copy Published User')
  const source = await createWorksheet(context, 'Published Copy Source')
  await publishWorksheet(context, source.id)

  await page.goto('/worksheets')

  const table = page.getByRole('table')
  const sourceRow = table.locator('tbody tr').filter({ hasText: source.title })
  await clickCopyWorksheet(page, sourceRow)

  await expect(toasterList(page).getByText('Worksheet copied')).toBeVisible()
  const rows = table.locator('tbody tr')
  await expect(rows).toHaveCount(2)
  const copyRow = rows.nth(0)
  await expect(copyRow).toContainText('Copy of Published Copy Source')
  await expect(
    copyRow.getByRole('cell', { name: 'No', exact: true }),
  ).toBeVisible()
  const sourceRowAfter = rows.nth(1)
  await expect(sourceRowAfter).toContainText('Published Copy Source')
  await expect(
    sourceRowAfter.getByRole('cell', { name: 'Yes', exact: true }),
  ).toBeVisible()
})

test('shows the API error toast and keeps the list unchanged when a copy fails', async ({
  context,
  page,
}) => {
  await signUp(context, 'Copy Failure User')
  const source = await createWorksheet(context, 'Stale Copy Source')

  await page.goto('/worksheets')

  const table = page.getByRole('table')
  const row = table.locator('tbody tr').filter({ hasText: source.title })
  await openActionsMenu(page, row)
  await deleteWorksheet(context, source.id)

  const copyItem = page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Copy worksheet', exact: true })
  await expect(copyItem).toBeVisible()
  await waitForHydration(page, copyItem)
  await copyItem.click()

  await expect(
    toasterList(page).getByText('Worksheet not found', { exact: true }),
  ).toBeVisible()
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await expect(row).toBeVisible()
})
