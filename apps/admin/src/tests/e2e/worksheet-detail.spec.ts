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
  return (await res.json()) as { id: string; position: number }
}

// The worksheet detail page of one worksheet.
function worksheetUrl(worksheetId: string) {
  return `/worksheets/${worksheetId}`
}

// The question view page of one question.
function questionUrl(worksheetId: string, questionId: string) {
  return `/worksheets/${worksheetId}/questions/${questionId}`
}

test('shows the worksheet title as the page heading', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Heading')
  const worksheet = await createWorksheet(context, 'Algebra Basics')

  await page.goto(worksheetUrl(worksheet.id))

  await expect(
    page.getByRole('heading', { name: 'Algebra Basics' }),
  ).toBeVisible()
})

test('lists the questions in position order with the required columns', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Table')
  const worksheet = await createWorksheet(context, 'Table Worksheet')
  // The API orders by position, so the page must render the rows in
  // that order, whatever the create order was.
  await createQuestion(context, worksheet.id, 3, 'Detail Prompt Three')
  await createQuestion(context, worksheet.id, 1, 'Detail Prompt One')
  await createQuestion(context, worksheet.id, 2, 'Detail Prompt Two')

  await page.goto(worksheetUrl(worksheet.id))

  const table = page.getByRole('table')
  await expect(table).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /position/i }),
  ).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /prompt/i }),
  ).toBeVisible()
  await expect(table.getByRole('columnheader', { name: /type/i })).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /points/i }),
  ).toBeVisible()
  await expect(table.locator('tbody tr')).toHaveCount(3)
  await expect(table.locator('tbody tr').nth(0)).toContainText(
    'Detail Prompt One',
  )
  await expect(table.locator('tbody tr').nth(1)).toContainText(
    'Detail Prompt Two',
  )
  await expect(table.locator('tbody tr').nth(2)).toContainText(
    'Detail Prompt Three',
  )
})

test('shows an add question link above the table', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Add Link')
  const worksheet = await createWorksheet(context, 'Add Link Worksheet')

  await page.goto(worksheetUrl(worksheet.id))

  const link = page.getByRole('link', { name: /add question/i })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute(
    'href',
    `/worksheets/${worksheet.id}/questions/new`,
  )
  await expect(page.getByRole('table')).toBeVisible()
})

test('links each question row to the question view page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Row Link')
  const worksheet = await createWorksheet(context, 'Row Link Worksheet')
  const questions = [
    {
      row: await createQuestion(
        context,
        worksheet.id,
        1,
        'Row Link Prompt One',
      ),
      prompt: 'Row Link Prompt One',
    },
    {
      row: await createQuestion(
        context,
        worksheet.id,
        2,
        'Row Link Prompt Two',
      ),
      prompt: 'Row Link Prompt Two',
    },
  ]

  await page.goto(worksheetUrl(worksheet.id))

  const table = page.getByRole('table')
  for (const question of questions) {
    const row = table.locator('tbody tr').filter({ hasText: question.prompt })
    const link = row.getByRole('link').first()
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute(
      'href',
      questionUrl(worksheet.id, question.row.id),
    )
  }
})

test('shows a placeholder question page for a question link', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Question Page')
  const worksheet = await createWorksheet(context, 'Question Page Worksheet')
  const question = await createQuestion(
    context,
    worksheet.id,
    1,
    'Question Page Prompt',
  )

  await page.goto(questionUrl(worksheet.id, question.id))

  await expect(page.getByRole('heading', { name: /question/i })).toBeVisible()
})

test('shows a not-found state for an unknown worksheet', async ({
  context,
  page,
}) => {
  // The name must not contain the words of the assertion regex below.
  // The navbar shows the name in the DOM, so a name like "Not Found"
  // would add a second match for getByText(/not found/i).
  await signUp(context, 'Detail Unknown Worksheet')

  await page.goto(worksheetUrl(crypto.randomUUID()))

  await expect(page.getByText(/not found/i)).toBeVisible()
})
