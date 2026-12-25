import { expect, test } from '@playwright/test'
import type { BrowserContext } from '@playwright/test'

import { signUp } from '../sign-up'
import { ADMIN_URL, API_URL } from '../urls'

// A 1x1 pixel PNG. The image must load, so the visibility check of the
// prompt image works.
const PROMPT_IMAGE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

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

// Starts one submission through the API with the session of the
// context. The caller becomes the learner. Returns the header.
async function startSubmission(context: BrowserContext, worksheetId: string) {
  const res = await context.request.post(
    `${API_URL}/api/v1/worksheets/${worksheetId}/submissions`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; status: string }
}

// One option of a question owner view.
type QuestionOption = {
  id: string
  label: string
  position: number
  isCorrect?: boolean
}

// One answer slot of a question owner view.
type QuestionAnswerSlot = {
  id: string
  slotIndex: number
  slotLabel: string | null
  expectedAnswer?: string | null
}

// One question owner view returned by the API.
type Question = {
  id: string
  position: number
  questionType: string
  promptText: string | null
  promptImageUrl: string | null
  options: QuestionOption[]
  answerSlots: QuestionAnswerSlot[]
}

// Creates one question through the API with the session of the
// context. Returns the created row so a test can read the option and
// answer slot ids.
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
  return (await res.json()) as Question
}

// Answers a choice question with the options of the given labels.
async function answerChoice(
  context: BrowserContext,
  worksheetId: string,
  question: Question,
  labels: string[],
) {
  const optionIds = labels.map((label) => {
    const option = question.options.find((row) => row.label === label)
    if (!option) {
      throw new Error(`Question ${question.id} has no option ${label}`)
    }
    return option.id
  })
  const res = await context.request.post(
    `${API_URL}/api/v1/worksheets/${worksheetId}/questions/${question.id}/answer`,
    {
      headers: { Origin: ADMIN_URL },
      data: { optionIds },
    },
  )
  expect(res.status()).toBe(201)
}

// Answers a text question with one answer text per slot index.
async function answerText(
  context: BrowserContext,
  worksheetId: string,
  question: Question,
  answers: Array<{ slotIndex: number; answerText: string }>,
) {
  const rows = answers.map(({ slotIndex, answerText: text }) => {
    const slot = question.answerSlots.find((row) => row.slotIndex === slotIndex)
    if (!slot) {
      throw new Error(`Question ${question.id} has no slot ${slotIndex}`)
    }
    return { slotId: slot.id, answerText: text }
  })
  const res = await context.request.post(
    `${API_URL}/api/v1/worksheets/${worksheetId}/questions/${question.id}/answer`,
    {
      headers: { Origin: ADMIN_URL },
      data: { answers: rows },
    },
  )
  expect(res.status()).toBe(201)
}

// Builds one worksheet with four questions and a learner submission.
// One question is correct, two are wrong, and one is unanswered.
async function createAnsweredQuiz(
  owner: BrowserContext,
  learner: BrowserContext,
  title: string,
) {
  const worksheet = await createWorksheet(owner, title)
  const correct = await createQuestion(owner, worksheet.id, {
    position: 1,
    questionType: 'short_text',
    promptText: 'Say the greeting',
    promptImageUrl: PROMPT_IMAGE,
    answerSlots: [
      { slotIndex: 1, slotLabel: 'Greeting', expectedAnswer: 'Hello' },
    ],
  })
  const wrongChoice = await createQuestion(owner, worksheet.id, {
    position: 2,
    questionType: 'single_choice',
    promptText: 'Choose the blue option',
    options: [
      { label: 'Red choice', position: 1, isCorrect: false },
      { label: 'Blue choice', position: 2, isCorrect: true },
    ],
  })
  const wrongText = await createQuestion(owner, worksheet.id, {
    position: 3,
    questionType: 'multi_text',
    promptText: 'Name two colors',
    answerSlots: [
      { slotIndex: 1, slotLabel: 'First', expectedAnswer: 'Green' },
      { slotIndex: 2, slotLabel: 'Second', expectedAnswer: 'Yellow' },
    ],
  })
  const unanswered = await createQuestion(owner, worksheet.id, {
    position: 4,
    questionType: 'short_text',
    promptText: 'Leave the box empty',
    answerSlots: [
      { slotIndex: 1, slotLabel: 'Answer', expectedAnswer: 'Gamma' },
    ],
  })

  const submission = await startSubmission(learner, worksheet.id)
  await answerText(learner, worksheet.id, correct, [
    { slotIndex: 1, answerText: 'Hello' },
  ])
  await answerChoice(learner, worksheet.id, wrongChoice, ['Red choice'])
  await answerText(learner, worksheet.id, wrongText, [
    { slotIndex: 1, answerText: 'Purple' },
    { slotIndex: 2, answerText: 'Orange' },
  ])
  return { worksheet, submission, correct, wrongChoice, wrongText, unanswered }
}

// The submission detail page of one submission.
function detailUrl(worksheetId: string, submissionId: string) {
  return `/worksheets/${worksheetId}/submissions/${submissionId}`
}

// The submissions list page of one worksheet.
function listUrl(worksheetId: string) {
  return `/worksheets/${worksheetId}/submissions`
}

test('opens the submission detail page from a row link', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Owner Row Link')
  const worksheet = await createWorksheet(context, 'Row Link Worksheet')
  const learner = await browser.newContext()
  await signUp(learner, 'Learner Row Link')
  const submission = await startSubmission(learner, worksheet.id)

  await page.goto(listUrl(worksheet.id))

  const row = page.getByRole('row', { name: /Learner Row Link/ })
  await expect(row).toBeVisible()
  const link = row.getByRole('link')
  await expect(link).toHaveAttribute(
    'href',
    detailUrl(worksheet.id, submission.id),
  )
  await link.click()

  await expect(page).toHaveURL(
    new RegExp(`/worksheets/${worksheet.id}/submissions/${submission.id}$`),
  )
  await expect(
    page.getByRole('heading', { name: 'Row Link Worksheet' }),
  ).toBeVisible()
  const back = page.getByRole('link', { name: /back/i })
  await expect(back).toHaveAttribute('href', listUrl(worksheet.id))
})

test('shows the correct, wrong, and not answered or not graded counts', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Owner Counts')
  const learner = await browser.newContext()
  await signUp(learner, 'Learner Counts')
  const quiz = await createAnsweredQuiz(context, learner, 'Count Worksheet')

  await page.goto(detailUrl(quiz.worksheet.id, quiz.submission.id))

  await expect(
    page.getByRole('heading', { name: 'Count Worksheet' }),
  ).toBeVisible()
  const content = page.locator('body')
  await expect(content).toContainText(/in.?progress/i)
  await expect(content).toContainText(/Correct[^0-9]{0,10}1\b/i)
  await expect(content).toContainText(/Wrong[^0-9]{0,10}2\b/i)
  await expect(content).toContainText(/Not answered[^0-9]{0,30}1\b/i)
  await expect(content).toContainText(/Total[^0-9]{0,10}4\b/i)
})

test('shows each question with the learner answer and result', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Owner Question Rows')
  const learner = await browser.newContext()
  await signUp(learner, 'Learner Question Rows')
  const quiz = await createAnsweredQuiz(context, learner, 'Rows Worksheet')

  await page.goto(detailUrl(quiz.worksheet.id, quiz.submission.id))

  const optionsRow = page.getByRole('row', { name: /Choose the blue option/ })
  await expect(optionsRow).toBeVisible()
  await expect(optionsRow).toContainText(/single choice/i)
  await expect(optionsRow).toContainText('Red choice')
  await expect(optionsRow).toContainText('Blue choice')
  await expect(optionsRow).toContainText(/wrong/i)

  const textRow = page.getByRole('row', { name: /Name two colors/ })
  await expect(textRow).toBeVisible()
  await expect(textRow).toContainText(/multi text/i)
  await expect(textRow).toContainText('Purple')
  await expect(textRow).toContainText('Orange')
  await expect(textRow).toContainText('Green')
  await expect(textRow).toContainText('Yellow')
  await expect(textRow).toContainText(/wrong/i)

  const correctRow = page.getByRole('row', { name: /Say the greeting/ })
  await expect(correctRow).toBeVisible()
  await expect(correctRow).toContainText('Hello')
  await expect(correctRow).toContainText(/correct/i)
  const image = correctRow.locator('img')
  await expect(image).toBeVisible()
  await expect(image).toHaveAttribute('src', PROMPT_IMAGE)

  const unansweredRow = page.getByRole('row', {
    name: /Leave the box empty/,
  })
  await expect(unansweredRow).toBeVisible()
  await expect(unansweredRow).toContainText(/not answered|not graded/i)
})

test('shows the label of a selected option after the owner deletes it', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Owner Deleted Option')
  const learner = await browser.newContext()
  await signUp(learner, 'Learner Deleted Option')
  const worksheet = await createWorksheet(context, 'Deleted Option Worksheet')
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'single_choice',
    promptText: 'Pick the removed choice',
    options: [
      { label: 'Red choice', position: 1, isCorrect: false },
      { label: 'Blue choice', position: 2, isCorrect: true },
      { label: 'Removed choice', position: 3, isCorrect: false },
    ],
  })
  const submission = await startSubmission(learner, worksheet.id)
  await answerChoice(learner, worksheet.id, question, ['Removed choice'])
  const removed = question.options.find(
    (option) => option.label === 'Removed choice',
  )
  if (!removed) {
    throw new Error('The question has no removed choice')
  }
  const deleteRes = await context.request.delete(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions/${question.id}/options/${removed.id}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(deleteRes.status()).toBe(204)

  await page.goto(detailUrl(worksheet.id, submission.id))

  const row = page.getByRole('row', { name: /Pick the removed choice/ })
  await expect(row).toBeVisible()
  await expect(row).toContainText('Removed choice')
})

test('shows the not-found state for an unknown submission', async ({
  context,
  page,
}) => {
  await signUp(context, 'Owner Unknown Submission')
  const worksheet = await createWorksheet(context, 'Unknown Submission Sheet')

  await page.goto(detailUrl(worksheet.id, crypto.randomUUID()))

  await expect(
    page.getByRole('heading', { name: 'Submission not found' }),
  ).toBeVisible()
})

test('shows the not-found state for a submission of another worksheet', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Owner Foreign Worksheet')
  const worksheet = await createWorksheet(context, 'Foreign Submission Sheet')
  const other = await createWorksheet(context, 'Other Submission Sheet')
  const learner = await browser.newContext()
  await signUp(learner, 'Learner Foreign Worksheet')
  const submission = await startSubmission(learner, worksheet.id)

  await page.goto(detailUrl(other.id, submission.id))

  await expect(
    page.getByRole('heading', { name: 'Submission not found' }),
  ).toBeVisible()
})

test('shows the submissions page title', async ({ context, page }) => {
  await signUp(context, 'Owner Detail Title')
  const worksheet = await createWorksheet(context, 'Title Worksheet')

  await page.goto(detailUrl(worksheet.id, crypto.randomUUID()))

  await expect(page).toHaveTitle('Icecreambat Admin - Submissions')
})
