import { expect, test } from '@playwright/test'
import type { BrowserContext } from '@playwright/test'

import { signUp } from '../sign-up'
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
function worksheetRow(page: import('@playwright/test').Page, title: string) {
  return page
    .getByRole('table')
    .locator('tbody tr')
    .filter({ hasText: title })
}

// The table row of one question on the detail page.
function questionRow(page: import('@playwright/test').Page, prompt: string) {
  return page
    .getByRole('table')
    .locator('tbody tr')
    .filter({ hasText: prompt })
}

// The open menu of one row can cover the Actions button of the next
// row. A keyboard activation of the summary still toggles the menu,
// without a click point under the open menu.
async function openAnotherRowMenu(
  page: import('@playwright/test').Page,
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
  await row.getByRole('button', { name: 'Actions' }).click()
  const menu = row.getByRole('menu')
  await expect(menu).toBeVisible()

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
  await firstRow.getByRole('button', { name: 'Actions' }).click()
  const firstMenu = firstRow.getByRole('menu')
  await expect(firstMenu).toBeVisible()

  await openAnotherRowMenu(page, secondRow)

  // At most one Actions menu is open at a time.
  await expect(firstMenu).toBeHidden()
  await expect(secondRow.getByRole('menu')).toBeVisible()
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
  await row.getByRole('button', { name: 'Actions' }).click()
  const menu = row.getByRole('menu')
  await expect(menu).toBeVisible()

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
  await firstRow.getByRole('button', { name: 'Actions' }).click()
  const firstMenu = firstRow.getByRole('menu')
  await expect(firstMenu).toBeVisible()

  await openAnotherRowMenu(page, secondRow)

  // At most one Actions menu is open at a time.
  await expect(firstMenu).toBeHidden()
  await expect(secondRow.getByRole('menu')).toBeVisible()
})
