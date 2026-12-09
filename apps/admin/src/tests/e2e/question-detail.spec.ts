import { expect, test } from '@playwright/test'
import type { BrowserContext } from '@playwright/test'

import { signUp } from '../sign-up'
import { ADMIN_URL, API_URL } from '../urls'

// A 1x1 pixel PNG. The image must load, so the visibility check of the
// prompt image works.
const PROMPT_IMAGE_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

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

// Creates one question through the API with the session of the
// context. The body holds all question fields, so a test can create
// any question type. Returns the created row so a test can use the id.
async function createQuestion(
  context: BrowserContext,
  worksheetId: string,
  body: Record<string, unknown>,
) {
  const res = await context.request.post(
    `${API_URL}/api/v1/worksheets/${worksheetId}/questions`,
    {
      headers: { Origin: ADMIN_URL },
      data: body,
    },
  )
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; position: number }
}

// Publishes one worksheet through the API with the session of the
// context, so the question view page runs against a published state.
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

// The question view page of one question.
function questionUrl(worksheetId: string, questionId: string) {
  return `/worksheets/${worksheetId}/questions/${questionId}`
}

test('shows the prompt text as the page heading', async ({ context, page }) => {
  await signUp(context, 'Question Detail Heading')
  const worksheet = await createWorksheet(context, 'Heading Worksheet')
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'short_text',
    promptText: 'What is 2 + 2?',
    points: 1,
    answerSlots: [{ slotIndex: 1 }],
  })

  await page.goto(questionUrl(worksheet.id, question.id))

  await expect(
    page.getByRole('heading', { name: 'What is 2 + 2?' }),
  ).toBeVisible()
})

test('links the breadcrumb back to the worksheet page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Question Detail Breadcrumb')
  const worksheet = await createWorksheet(context, 'Breadcrumb Worksheet')
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'short_text',
    promptText: 'Breadcrumb Prompt',
    points: 1,
    answerSlots: [{ slotIndex: 1 }],
  })

  await page.goto(questionUrl(worksheet.id, question.id))

  const link = page.getByRole('link', { name: 'Breadcrumb Worksheet' })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', `/worksheets/${worksheet.id}`)
})

test('falls back to the position as the heading when the prompt text is empty', async ({
  context,
  page,
}) => {
  await signUp(context, 'Question Detail Fallback')
  const worksheet = await createWorksheet(context, 'Fallback Worksheet')
  const question = await createQuestion(context, worksheet.id, {
    position: 2,
    questionType: 'short_text',
    promptText: null,
    points: 1,
    answerSlots: [{ slotIndex: 1 }],
  })

  await page.goto(questionUrl(worksheet.id, question.id))

  await expect(
    page.getByRole('heading', { name: 'Question 2' }),
  ).toBeVisible()
})

test('lists the options in position order and marks the correct option for a single choice question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Question Detail Single Choice')
  const worksheet = await createWorksheet(context, 'Single Choice Worksheet')
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'single_choice',
    promptText: 'Pick one option',
    points: 1,
    // Out of order on purpose. The page must sort by position.
    options: [
      { label: 'Gamma', position: 3, isCorrect: false },
      { label: 'Alpha', position: 1, isCorrect: false },
      { label: 'Beta', position: 2, isCorrect: true },
    ],
  })

  await page.goto(questionUrl(worksheet.id, question.id))

  const items = page.getByRole('list', { name: 'Options' }).getByRole('listitem')
  await expect(items).toHaveCount(3)
  await expect(items).toContainText(['Alpha', 'Beta', 'Gamma'])
  await expect(items.nth(1)).toContainText(/correct/i)
  await expect(items.nth(0)).not.toContainText(/correct/i)
  await expect(items.nth(2)).not.toContainText(/correct/i)
})

test('marks the correct options for a multiple choice question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Question Detail Multiple Choice')
  const worksheet = await createWorksheet(
    context,
    'Multiple Choice Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'multiple_choice',
    promptText: 'Pick every option that applies',
    points: 2,
    options: [
      { label: 'First', position: 1, isCorrect: true },
      { label: 'Second', position: 2, isCorrect: false },
      { label: 'Third', position: 3, isCorrect: true },
    ],
  })

  await page.goto(questionUrl(worksheet.id, question.id))

  const items = page.getByRole('list', { name: 'Options' }).getByRole('listitem')
  await expect(items).toHaveCount(3)
  await expect(items.nth(0)).toContainText(/correct/i)
  await expect(items.nth(1)).not.toContainText(/correct/i)
  await expect(items.nth(2)).toContainText(/correct/i)
})

test('lists the answer slots in slotIndex order with the expected answers for a text question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Question Detail Answer Slots')
  const worksheet = await createWorksheet(context, 'Answer Slots Worksheet')
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'multi_text',
    promptText: 'Fill in the blanks',
    points: 3,
    // Out of order on purpose. The page must sort by slotIndex.
    answerSlots: [
      {
        slotIndex: 2,
        slotLabel: 'Slot Two',
        expectedAnswer: 'nine',
      },
      {
        slotIndex: 1,
        slotLabel: 'Slot One',
        expectedAnswer: 'four',
      },
    ],
  })

  await page.goto(questionUrl(worksheet.id, question.id))

  const items = page
    .getByRole('list', { name: 'Answer slots' })
    .getByRole('listitem')
  await expect(items).toHaveCount(2)
  await expect(items).toContainText(['Slot One', 'Slot Two'])
  await expect(items.nth(0)).toContainText('four')
  await expect(items.nth(1)).toContainText('nine')
})

test('shows the prompt image when one is set', async ({ context, page }) => {
  await signUp(context, 'Question Detail Image')
  const worksheet = await createWorksheet(context, 'Image Worksheet')
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'short_text',
    promptText: 'Describe the image',
    promptImageUrl: PROMPT_IMAGE_DATA_URL,
    points: 1,
    answerSlots: [{ slotIndex: 1 }],
  })

  await page.goto(questionUrl(worksheet.id, question.id))

  const image = page.locator(`img[src="${PROMPT_IMAGE_DATA_URL}"]`)
  await expect(image).toBeVisible()
})

test('shows the points of the question', async ({ context, page }) => {
  await signUp(context, 'Question Detail Points')
  const worksheet = await createWorksheet(context, 'Points Worksheet')
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'short_text',
    promptText: 'Points Prompt',
    points: 3,
    answerSlots: [{ slotIndex: 1 }],
  })

  await page.goto(questionUrl(worksheet.id, question.id))

  await expect(page.getByText('3 points')).toBeVisible()
})

test('shows the edit question link with the correct href', async ({
  context,
  page,
}) => {
  await signUp(context, 'Question Detail Edit Link')
  const worksheet = await createWorksheet(context, 'Edit Link Worksheet')
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'short_text',
    promptText: 'Edit Link Prompt',
    points: 1,
    answerSlots: [{ slotIndex: 1 }],
  })

  await page.goto(questionUrl(worksheet.id, question.id))

  const link = page.getByRole('link', { name: 'Edit question' })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute(
    'href',
    `/worksheets/${worksheet.id}/questions/${question.id}/edit`,
  )
})

test('hides the edit question link for a published worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Question Detail Edit Link Published')
  const worksheet = await createWorksheet(
    context,
    'Edit Link Published Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'short_text',
    promptText: 'Edit Link Published Prompt',
    points: 1,
    answerSlots: [{ slotIndex: 1 }],
  })
  await publishWorksheet(context, worksheet.id)

  await page.goto(questionUrl(worksheet.id, question.id))

  await expect(page.getByRole('link', { name: 'Edit question' })).toHaveCount(0)
})

test('shows an error state with a link back to the worksheet for an unknown question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Question Detail Unknown Question')
  const worksheet = await createWorksheet(context, 'Unknown Question Worksheet')

  await page.goto(questionUrl(worksheet.id, crypto.randomUUID()))

  await expect(page.getByText(/not found/i)).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Unknown Question Worksheet' }),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Unknown Question Worksheet' }),
  ).toHaveAttribute('href', `/worksheets/${worksheet.id}`)
})
