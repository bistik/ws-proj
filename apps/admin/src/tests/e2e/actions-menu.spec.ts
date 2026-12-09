import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { openActionsMenu } from '../hydration'
import { ADMIN_URL, API_URL } from '../urls'

// Creates a worksheet through the API with the session of the
// context. Returns the created row so a test can use the id.
async function createWorksheet(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/worksheets`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; title: string }
}

// Creates one short text question through the API with the session
// of the context. Returns the created row so a test can use the id.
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
        points: 1,
        answerSlots: [{ slotIndex: 1 }],
      },
    },
  )
  expect(res.status()).toBe(201)
  const question = (await res.json()) as { id: string; position: number }
  return { ...question, prompt: promptText }
}

// The table row of one worksheet on the list page.
function worksheetRow(page: Page, title: string) {
  return page.getByRole('table').locator('tbody tr').filter({ hasText: title })
}

// The table row of one question on the detail page.
function questionRow(page: Page, prompt: string) {
  return page.getByRole('table').locator('tbody tr').filter({ hasText: prompt })
}

// The open menu of one row covers the Actions button of the next
// row. A keyboard activation still reaches the trigger, and the
// focus outside closes the open menu of the previous row.
async function openAnotherRowMenu(
  page: Page,
  row: ReturnType<typeof worksheetRow>,
) {
  await row.getByRole('button', { name: 'Actions' }).focus()
  await page.keyboard.press('Enter')
}

test('closes the row menu on a click outside', async ({ context, page }) => {
  await signUp(context, 'Menu Outside User')
  await createWorksheet(context, 'Outside Click Worksheet')

  await page.goto('/worksheets')

  const row = worksheetRow(page, 'Outside Click Worksheet')
  await openActionsMenu(page, row)
  const menu = page.getByRole('menu')

  // A click on the page heading is outside of the menu.
  await page.getByRole('heading', { name: /worksheets/i }).click()

  await expect(menu).toBeHidden()
})

test('closes the open row menu when another row opens its menu', async ({
  context,
  page,
}) => {
  await signUp(context, 'Menu Switch User')
  await createWorksheet(context, 'First Row Worksheet')
  await createWorksheet(context, 'Second Row Worksheet')

  await page.goto('/worksheets')

  const firstRow = worksheetRow(page, 'First Row Worksheet')
  const secondRow = worksheetRow(page, 'Second Row Worksheet')
  await openActionsMenu(page, firstRow)

  await openAnotherRowMenu(page, secondRow)

  // At most one Actions menu is open at a time. The menu content is
  // portaled, so the trigger state marks which menu is open.
  await expect(
    firstRow.getByRole('button', { name: 'Actions' }),
  ).toHaveAttribute('aria-expanded', 'false')
  await expect(
    secondRow.getByRole('button', { name: 'Actions' }),
  ).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('menu')).toHaveCount(1)
})

test('closes the question row menu on a click outside', async ({
  context,
  page,
}) => {
  await signUp(context, 'Question Outside User')
  const worksheet = await createWorksheet(context, 'Question Outside Worksheet')
  await createQuestion(
    context,
    worksheet.id,
    1,
    'Outside Click Question Prompt',
  )

  await page.goto(`/worksheets/${worksheet.id}`)

  const row = questionRow(page, 'Outside Click Question Prompt')
  await openActionsMenu(page, row)
  const menu = page.getByRole('menu')

  // A click on the page heading is outside of the menu.
  await page
    .getByRole('heading', { name: 'Question Outside Worksheet' })
    .click()

  await expect(menu).toBeHidden()
})

test('closes the open question row menu when another row opens its menu', async ({
  context,
  page,
}) => {
  await signUp(context, 'Question Switch User')
  const worksheet = await createWorksheet(context, 'Question Switch Worksheet')
  await createQuestion(context, worksheet.id, 1, 'First Row Prompt')
  await createQuestion(context, worksheet.id, 2, 'Second Row Prompt')

  await page.goto(`/worksheets/${worksheet.id}`)

  const firstRow = questionRow(page, 'First Row Prompt')
  const secondRow = questionRow(page, 'Second Row Prompt')
  await openActionsMenu(page, firstRow)

  await openAnotherRowMenu(page, secondRow)

  // At most one Actions menu is open at a time. The menu content is
  // portaled, so the trigger state marks which menu is open.
  await expect(
    firstRow.getByRole('button', { name: 'Actions' }),
  ).toHaveAttribute('aria-expanded', 'false')
  await expect(
    secondRow.getByRole('button', { name: 'Actions' }),
  ).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('menu')).toHaveCount(1)
})
