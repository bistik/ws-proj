import { expect, test } from '@playwright/test'
import type { BrowserContext } from '@playwright/test'

import { signUp } from '../sign-up'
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
  const draft = await createWorksheet(context, 'Draft Row')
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
  await row.getByRole('button', { name: /actions/i }).click()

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
  await row.getByRole('button', { name: /actions/i }).click()

  const menu = page.getByRole('menu')
  await expect(menu.getByText('Edit worksheet')).toBeVisible()
  await expect(menu.getByText('Add question')).toBeVisible()
})
