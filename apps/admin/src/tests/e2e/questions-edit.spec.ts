import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { toasterList } from '../toaster'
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

// Starts one submission with the session of the context. The owner
// becomes the learner. Returns the header so a test can save answers.
async function startSubmission(context: BrowserContext, worksheetId: string) {
  const res = await context.request.post(
    `${API_URL}/api/v1/worksheets/${worksheetId}/submissions`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect([200, 201]).toContain(res.status())
  return (await res.json()) as { id: string }
}

// Answers one text question through the one-time graded answer
// route.
async function answerTextQuestion(
  context: BrowserContext,
  worksheetId: string,
  questionId: string,
  slotId: string,
) {
  const res = await context.request.post(
    `${API_URL}/api/v1/worksheets/${worksheetId}/questions/${questionId}/answer`,
    {
      headers: { Origin: ADMIN_URL },
      data: { answers: [{ slotId, answerText: 'E2E answer' }] },
    },
  )
  expect(res.status()).toBe(201)
}

// Fetches one question with the session of the context. Returns the
// full row, so a test can read the answer slot ids.
async function getQuestion(context: BrowserContext, url: string) {
  const res = await context.request.get(url, { headers: { Origin: ADMIN_URL } })
  expect(res.status()).toBe(200)
  return (await res.json()) as {
    answerSlots: Array<{ id: string }>
  }
}

// The edit page of one question.
function editUrl(worksheetId: string, questionId: string) {
  return `/worksheets/${worksheetId}/questions/${questionId}/edit`
}

// The question view page of one question.
function questionUrl(worksheetId: string, questionId: string) {
  return `/worksheets/${worksheetId}/questions/${questionId}`
}

// The prompt field of the edit form. The label is the anchor.
function promptField(page: Page) {
  return page.getByLabel(/prompt text/i)
}

// The position field of the edit form. The label is the anchor.
function positionField(page: Page) {
  return page.getByLabel(/position/i)
}

// The submit button of the edit form.
function submitButton(page: Page) {
  return page.getByRole('button', { name: /save/i })
}

// The breadcrumb of the page.
function breadcrumb(page: Page) {
  return page.getByRole('navigation', { name: 'Breadcrumb' })
}

// React attaches its props to the form only after hydration. Before
// that, a fill never reaches the form state, and a click submits the
// form natively.
async function waitForHydration(page: Page) {
  await page.waitForFunction(() => {
    const form = document.querySelector('form')
    return (
      form !== null &&
      Object.keys(form).some((key) => key.startsWith('__reactProps$'))
    )
  })
}

// Watches the POST requests the browser makes and records their
// bodies. The update runs through a server function, which the
// browser sends as one POST. The devtools pipe /__tsd is not
// traffic, so it is not counted. The delay slows each request, so a
// test can act while one runs.
async function trackPostBodies(page: Page, delayMs = 0) {
  const bodies: string[] = []
  await page.route('**/*', async (route) => {
    const request = route.request()
    const isTraffic =
      request.method() === 'POST' && !request.url().includes('/__tsd/')
    if (!isTraffic) {
      await route.continue()
      return
    }
    bodies.push(request.postData() ?? '')
    if (delayMs > 0) {
      await page.waitForTimeout(delayMs)
    }
    await route.continue()
  })
  return {
    get count() {
      return bodies.length
    },
    bodies,
  }
}

// Aborts every POST the browser makes, like a network failure.
async function abortPosts(page: Page) {
  await page.route('**/*', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue()
      return
    }
    await route.abort('connectionfailed')
  })
}

test('shows the form pre-filled with the current values for a short text question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Prefill')
  const worksheet = await createWorksheet(context, 'Edit Prefill Worksheet')
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'short_text',
    promptText: 'E2E Edit Prefill Prompt',
    answerSlots: [{ slotIndex: 1 }],
  })

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)

  await expect(promptField(page)).toHaveValue('E2E Edit Prefill Prompt')
  await expect(positionField(page)).toHaveValue('1')
  await expect(page.getByLabel(/points/i)).toHaveCount(0)
})

test('shows the breadcrumb with the worksheet link, the question link, and the title', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Breadcrumb')
  const worksheet = await createWorksheet(context, 'Edit Breadcrumb Worksheet')
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'short_text',
    promptText: 'E2E Edit Breadcrumb Prompt',
    answerSlots: [{ slotIndex: 1 }],
  })

  await page.goto(editUrl(worksheet.id, question.id))

  const nav = breadcrumb(page)
  const worksheetLink = nav.getByRole('link', {
    name: 'Edit Breadcrumb Worksheet',
  })
  await expect(worksheetLink).toBeVisible()
  await expect(worksheetLink).toHaveAttribute(
    'href',
    `/worksheets/${worksheet.id}`,
  )

  const questionLink = nav.getByRole('link', { name: 'Question', exact: true })
  await expect(questionLink).toBeVisible()
  await expect(questionLink).toHaveAttribute(
    'href',
    questionUrl(worksheet.id, question.id),
  )

  // The title is the last crumb. It is plain text, not a link.
  await expect(nav).toContainText('E2E Edit Breadcrumb Prompt')
  await expect(
    nav.getByRole('link', {
      name: 'E2E Edit Breadcrumb Prompt',
      exact: true,
    }),
  ).toHaveCount(0)
})

test('rejects an empty prompt without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Empty Prompt')
  const worksheet = await createWorksheet(context, 'Edit Empty Worksheet')
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'short_text',
    promptText: 'E2E Edit Empty Prompt',
    answerSlots: [{ slotIndex: 1 }],
  })
  const posts = await trackPostBodies(page)

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await promptField(page).fill('')
  await submitButton(page).click()

  await expect(
    page.getByText(/enter a prompt|required|cannot be empty/i),
  ).toBeVisible()
  // Validation blocks the submit before it starts, so the submit
  // state never turns on. The button check polls for a window, so a
  // request that slipped through would still fail the test.
  await expect(submitButton(page)).toBeEnabled()
  expect(posts.count).toBe(0)
})

test('updates a short text question, confirms with a toast, and redirects to the question view', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Happy')
  const worksheet = await createWorksheet(context, 'Edit Happy Worksheet')
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'short_text',
    promptText: 'E2E Edit Original Prompt',
    answerSlots: [{ slotIndex: 1 }],
  })
  const posts = await trackPostBodies(page)

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await promptField(page).fill('E2E Edit Updated Prompt')
  await positionField(page).fill('2')
  await submitButton(page).click()

  await expect(toasterList(page).getByText(/saved|updated/i)).toBeVisible()
  await expect(page).toHaveURL(questionUrl(worksheet.id, question.id))
  expect(posts.count).toBe(1)

  // The request body holds the new values. The prompt text and the
  // field names must appear in it.
  expect(posts.bodies[0]).toContain('E2E Edit Updated Prompt')
  expect(posts.bodies[0]).toContain('position')
  expect(posts.bodies[0]).not.toContain('points')

  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body).toMatchObject({
    promptText: 'E2E Edit Updated Prompt',
    position: 2,
  })
})

test('disables the submit button and sends only one request during a double submit', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Double')
  const worksheet = await createWorksheet(context, 'Edit Double Worksheet')
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'short_text',
    promptText: 'E2E Edit Double Prompt',
    answerSlots: [{ slotIndex: 1 }],
  })
  const posts = await trackPostBodies(page, 750)

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await promptField(page).fill('E2E Edit Double Updated Prompt')
  const button = submitButton(page)

  // Two clicks in the same tick, before React re-renders with
  // disabled. The submit guard, not the state, blocks the second.
  await button.evaluate((el) => {
    const target = el as HTMLButtonElement
    target.click()
    target.click()
  })

  await expect(button).toBeDisabled()
  await expect(page.getByTestId('save-question-spinner')).toBeVisible()
  await expect(page).toHaveURL(questionUrl(worksheet.id, question.id))
  expect(posts.count).toBe(1)
})

test('shows a generic error and keeps the form values when the request fails', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Offline')
  const worksheet = await createWorksheet(context, 'Edit Offline Worksheet')
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'short_text',
    promptText: 'E2E Edit Offline Prompt',
    answerSlots: [{ slotIndex: 1 }],
  })
  await abortPosts(page)

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await promptField(page).fill('E2E Edit Offline Updated Prompt')
  await positionField(page).fill('2')
  await submitButton(page).click()

  await expect(
    page.getByText(/failed|error|unavailable|try again/i),
  ).toBeVisible()
  await expect(promptField(page)).toHaveValue('E2E Edit Offline Updated Prompt')
  await expect(positionField(page)).toHaveValue('2')
  await expect(page).toHaveURL(editUrl(worksheet.id, question.id))
})

test('shows the API error when another question already uses the position', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Position Taken')
  const worksheet = await createWorksheet(
    context,
    'Edit Position Taken Worksheet',
  )
  const first = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'short_text',
    promptText: 'E2E Edit Position Taken First',
    answerSlots: [{ slotIndex: 1 }],
  })
  const second = await createQuestion(context, worksheet.id, {
    position: 2,
    questionType: 'short_text',
    promptText: 'E2E Edit Position Taken Second',
    answerSlots: [{ slotIndex: 1 }],
  })

  await page.goto(editUrl(worksheet.id, second.id))
  await waitForHydration(page)
  await positionField(page).fill('1')
  await submitButton(page).click()

  // The API answers 400 with its own message, and the form shows it
  // instead of the generic wording.
  await expect(page.getByText(/position already in use/i)).toBeVisible()
  await expect(page).toHaveURL(editUrl(worksheet.id, second.id))
  await expect(promptField(page)).toHaveValue('E2E Edit Position Taken Second')

  // The first question still holds position 1.
  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions/${first.id}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(await res.json()).toMatchObject({ position: 1 })
})

test('updates a question after a submission without a points lock', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit After Submission')
  const worksheet = await createWorksheet(
    context,
    'Edit After Submission Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'short_text',
    promptText: 'E2E Edit After Submission Prompt',
    answerSlots: [{ slotIndex: 1 }],
  })

  await startSubmission(context, worksheet.id)
  const saved = await getQuestion(
    context,
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
  )
  await answerTextQuestion(
    context,
    worksheet.id,
    question.id,
    saved.answerSlots[0].id,
  )

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await expect(page.getByLabel(/points/i)).toHaveCount(0)
  await promptField(page).fill('E2E Edited After Submission')
  await submitButton(page).click()

  await expect(toasterList(page).getByText(/saved|updated/i)).toBeVisible()
  await expect(page).toHaveURL(questionUrl(worksheet.id, question.id))
  await expect(page.getByText(/points are read-only/i)).toHaveCount(0)

  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body).toMatchObject({
    promptText: 'E2E Edited After Submission',
  })
  expect(body).not.toHaveProperty('points')
})

test('shows the form pre-filled with the current values for a multi text question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Multi Prefill')
  const worksheet = await createWorksheet(
    context,
    'Edit Multi Prefill Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 2,
    questionType: 'multi_text',
    promptText: 'E2E Multi Edit Prefill Prompt',
    answerSlots: [
      { slotIndex: 1, slotLabel: 'Slot One', expectedAnswer: 'four' },
      { slotIndex: 2, slotLabel: 'Slot Two', expectedAnswer: 'nine' },
    ],
  })

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)

  await expect(promptField(page)).toHaveValue('E2E Multi Edit Prefill Prompt')
  await expect(positionField(page)).toHaveValue('2')
  await expect(page.getByLabel(/points/i)).toHaveCount(0)
})

test('rejects an empty prompt without sending a request for a multi text question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Multi Empty Prompt')
  const worksheet = await createWorksheet(
    context,
    'Edit Multi Empty Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'multi_text',
    promptText: 'E2E Multi Edit Empty Prompt',
    answerSlots: [{ slotIndex: 1, slotLabel: 'A', expectedAnswer: 'B' }],
  })
  const posts = await trackPostBodies(page)

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await promptField(page).fill('')
  await submitButton(page).click()

  await expect(
    page.getByText(/enter a prompt|required|cannot be empty/i),
  ).toBeVisible()
  await expect(submitButton(page)).toBeEnabled()
  expect(posts.count).toBe(0)
})

test('updates a multi text question, confirms with a toast, and redirects to the question view', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Multi Happy')
  const worksheet = await createWorksheet(
    context,
    'Edit Multi Happy Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'multi_text',
    promptText: 'E2E Multi Edit Original Prompt',
    answerSlots: [
      { slotIndex: 1, slotLabel: 'Slot One', expectedAnswer: 'four' },
      { slotIndex: 2, slotLabel: 'Slot Two', expectedAnswer: 'nine' },
    ],
  })
  const posts = await trackPostBodies(page)

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await promptField(page).fill('E2E Multi Edit Updated Prompt')
  await positionField(page).fill('2')
  await submitButton(page).click()

  await expect(toasterList(page).getByText(/saved|updated/i)).toBeVisible()
  await expect(page).toHaveURL(questionUrl(worksheet.id, question.id))
  expect(posts.count).toBe(1)

  // The request body holds the new values. The prompt text and the
  // field names must appear in it.
  expect(posts.bodies[0]).toContain('E2E Multi Edit Updated Prompt')
  expect(posts.bodies[0]).toContain('position')
  expect(posts.bodies[0]).not.toContain('points')

  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body).toMatchObject({
    promptText: 'E2E Multi Edit Updated Prompt',
    position: 2,
  })
  // The form sends the loaded slot values, so they round-trip unchanged.
  expect(body.answerSlots).toMatchObject([
    { slotLabel: 'Slot One', expectedAnswer: 'four' },
    { slotLabel: 'Slot Two', expectedAnswer: 'nine' },
  ])
})

test('shows a generic error and keeps the form values when the multi text save fails', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Multi Offline')
  const worksheet = await createWorksheet(
    context,
    'Edit Multi Offline Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'multi_text',
    promptText: 'E2E Multi Edit Offline Prompt',
    answerSlots: [{ slotIndex: 1, slotLabel: 'A', expectedAnswer: 'B' }],
  })
  await abortPosts(page)

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await promptField(page).fill('E2E Multi Edit Offline Updated Prompt')
  await positionField(page).fill('2')
  await submitButton(page).click()

  await expect(
    page.getByText(/failed|error|unavailable|try again/i),
  ).toBeVisible()
  await expect(promptField(page)).toHaveValue(
    'E2E Multi Edit Offline Updated Prompt',
  )
  await expect(positionField(page)).toHaveValue('2')
  await expect(page).toHaveURL(editUrl(worksheet.id, question.id))
})

test('shows the form pre-filled with the current values for a single choice question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Choice Prefill')
  const worksheet = await createWorksheet(
    context,
    'Edit Choice Prefill Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 2,
    questionType: 'single_choice',
    promptText: 'E2E Choice Edit Prefill Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
    ],
  })

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)

  await expect(promptField(page)).toHaveValue('E2E Choice Edit Prefill Prompt')
  await expect(positionField(page)).toHaveValue('2')
  await expect(page.getByLabel(/points/i)).toHaveCount(0)
  // The placeholder note for the types without a form must not show.
  await expect(page.getByText(/separate issue/i)).toHaveCount(0)
})

test('rejects an empty prompt without sending a request for a single choice question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Choice Empty Prompt')
  const worksheet = await createWorksheet(
    context,
    'Edit Choice Empty Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'single_choice',
    promptText: 'E2E Choice Edit Empty Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
    ],
  })
  const posts = await trackPostBodies(page)

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await promptField(page).fill('')
  await submitButton(page).click()

  await expect(
    page.getByText(/enter a prompt|required|cannot be empty/i),
  ).toBeVisible()
  await expect(submitButton(page)).toBeEnabled()
  expect(posts.count).toBe(0)
})

test('updates a single choice question, confirms with a toast, and redirects to the question view', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Choice Happy')
  const worksheet = await createWorksheet(
    context,
    'Edit Choice Happy Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'single_choice',
    promptText: 'E2E Choice Edit Original Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
    ],
  })
  const posts = await trackPostBodies(page)

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await promptField(page).fill('E2E Choice Edit Updated Prompt')
  await positionField(page).fill('2')
  await submitButton(page).click()

  await expect(toasterList(page).getByText(/saved|updated/i)).toBeVisible()
  await expect(page).toHaveURL(questionUrl(worksheet.id, question.id))
  expect(posts.count).toBe(1)

  // The request body holds the scalar values and the option rows.
  // The loaded labels and correct marks go out unchanged, so the
  // options round-trip.
  expect(posts.bodies[0]).toContain('E2E Choice Edit Updated Prompt')
  expect(posts.bodies[0]).toContain('position')
  expect(posts.bodies[0]).not.toContain('points')
  expect(posts.bodies[0]).toContain('options')

  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body).toMatchObject({
    promptText: 'E2E Choice Edit Updated Prompt',
    position: 2,
  })
  // The form does not touch the options, so they round-trip unchanged.
  expect(body.options).toMatchObject([
    { label: 'Option A', position: 1, isCorrect: true },
    { label: 'Option B', position: 2, isCorrect: false },
  ])
})

test('shows a generic error and keeps the form values when the single choice save fails', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Choice Offline')
  const worksheet = await createWorksheet(
    context,
    'Edit Choice Offline Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'single_choice',
    promptText: 'E2E Choice Edit Offline Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
    ],
  })
  await abortPosts(page)

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await promptField(page).fill('E2E Choice Edit Offline Updated Prompt')
  await positionField(page).fill('2')
  await submitButton(page).click()

  await expect(
    page.getByText(/failed|error|unavailable|try again/i),
  ).toBeVisible()
  await expect(promptField(page)).toHaveValue(
    'E2E Choice Edit Offline Updated Prompt',
  )
  await expect(positionField(page)).toHaveValue('2')
  await expect(page).toHaveURL(editUrl(worksheet.id, question.id))
})

test('shows the form pre-filled with the current values for a multiple choice question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit MC Prefill')
  const worksheet = await createWorksheet(context, 'Edit MC Prefill Worksheet')
  const question = await createQuestion(context, worksheet.id, {
    position: 2,
    questionType: 'multiple_choice',
    promptText: 'E2E MC Edit Prefill Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
    ],
  })

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)

  await expect(promptField(page)).toHaveValue('E2E MC Edit Prefill Prompt')
  await expect(positionField(page)).toHaveValue('2')
  await expect(page.getByLabel(/points/i)).toHaveCount(0)
  // The placeholder note for the types without a form must not show.
  await expect(page.getByText(/separate issue/i)).toHaveCount(0)
})

test('rejects an empty prompt without sending a request for a multiple choice question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit MC Empty Prompt')
  const worksheet = await createWorksheet(
    context,
    'Edit MC Empty Prompt Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'multiple_choice',
    promptText: 'E2E MC Edit Empty Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
    ],
  })
  const posts = await trackPostBodies(page)

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await promptField(page).fill('')
  await submitButton(page).click()

  await expect(
    page.getByText(/enter a prompt|required|cannot be empty/i),
  ).toBeVisible()
  await expect(submitButton(page)).toBeEnabled()
  expect(posts.count).toBe(0)
})

test('updates a multiple choice question, confirms with a toast, and redirects to the question view', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit MC Happy')
  const worksheet = await createWorksheet(context, 'Edit MC Happy Worksheet')
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'multiple_choice',
    promptText: 'E2E MC Edit Original Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
    ],
  })
  const posts = await trackPostBodies(page)

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await promptField(page).fill('E2E MC Edit Updated Prompt')
  await positionField(page).fill('2')
  await submitButton(page).click()

  await expect(toasterList(page).getByText(/saved|updated/i)).toBeVisible()
  await expect(page).toHaveURL(questionUrl(worksheet.id, question.id))
  expect(posts.count).toBe(1)

  // The request body holds the new values. The prompt text and the
  // field names must appear in it.
  expect(posts.bodies[0]).toContain('E2E MC Edit Updated Prompt')
  expect(posts.bodies[0]).toContain('position')
  expect(posts.bodies[0]).not.toContain('points')

  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body).toMatchObject({
    promptText: 'E2E MC Edit Updated Prompt',
    position: 2,
  })
  // The user does not touch the options, so they round-trip
  // unchanged.
  expect(body.options).toMatchObject([
    { label: 'Option A', position: 1, isCorrect: true },
    { label: 'Option B', position: 2, isCorrect: false },
  ])
})

test('shows a generic error and keeps the form values when the multiple choice save fails', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit MC Offline')
  const worksheet = await createWorksheet(context, 'Edit MC Offline Worksheet')
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'multiple_choice',
    promptText: 'E2E MC Edit Offline Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
    ],
  })
  await abortPosts(page)

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await promptField(page).fill('E2E MC Edit Offline Updated Prompt')
  await positionField(page).fill('2')
  await submitButton(page).click()

  await expect(
    page.getByText(/failed|error|unavailable|try again/i),
  ).toBeVisible()
  await expect(promptField(page)).toHaveValue(
    'E2E MC Edit Offline Updated Prompt',
  )
  await expect(positionField(page)).toHaveValue('2')
  await expect(page).toHaveURL(editUrl(worksheet.id, question.id))
})

test('shows the option rows pre-filled with the labels and the correct marks for a multiple choice question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit MC Options Prefill')
  const worksheet = await createWorksheet(
    context,
    'Edit MC Options Prefill Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'multiple_choice',
    promptText: 'E2E MC Edit Options Prefill Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
      { label: 'Option C', position: 3, isCorrect: true },
    ],
  })

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)

  const rows = page.getByTestId('option-row')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0).getByLabel('Option label')).toHaveValue('Option A')
  await expect(rows.nth(1).getByLabel('Option label')).toHaveValue('Option B')
  await expect(rows.nth(2).getByLabel('Option label')).toHaveValue('Option C')

  // Several options may carry the correct mark.
  await expect(rows.nth(0).getByLabel('Correct')).toBeChecked()
  await expect(rows.nth(1).getByLabel('Correct')).not.toBeChecked()
  await expect(rows.nth(2).getByLabel('Correct')).toBeChecked()
})

test('rejects an empty option label without sending a request for a multiple choice question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit MC Empty Option')
  const worksheet = await createWorksheet(
    context,
    'Edit MC Empty Option Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'multiple_choice',
    promptText: 'E2E MC Edit Empty Option Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
    ],
  })
  const posts = await trackPostBodies(page)

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await page.getByTestId('option-row').nth(1).getByLabel('Option label').fill('')
  await submitButton(page).click()

  await expect(page.getByText(/enter an option label/i)).toBeVisible()
  await expect(submitButton(page)).toBeEnabled()
  expect(posts.count).toBe(0)
})

test('rejects a multiple choice submit with no correct option without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit MC No Correct')
  const worksheet = await createWorksheet(
    context,
    'Edit MC No Correct Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'multiple_choice',
    promptText: 'E2E MC Edit No Correct Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
    ],
  })
  const posts = await trackPostBodies(page)

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await page.getByTestId('option-row').nth(0).getByLabel('Correct').uncheck()
  await submitButton(page).click()

  await expect(
    page.getByText(/mark at least one option as correct/i),
  ).toBeVisible()
  await expect(submitButton(page)).toBeEnabled()
  expect(posts.count).toBe(0)
})

test('updates the option labels and the correct marks of a multiple choice question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit MC Options')
  const worksheet = await createWorksheet(
    context,
    'Edit MC Options Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'multiple_choice',
    promptText: 'E2E MC Edit Options Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
      { label: 'Option C', position: 3, isCorrect: false },
    ],
  })
  const posts = await trackPostBodies(page)

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  const rows = page.getByTestId('option-row')
  await rows.nth(0).getByLabel('Option label').fill('Choice One')
  await rows.nth(2).getByLabel('Option label').fill('Choice Three')
  // The correct mark moves from the first to the third option.
  await rows.nth(0).getByLabel('Correct').uncheck()
  await rows.nth(2).getByLabel('Correct').check()
  await submitButton(page).click()

  await expect(toasterList(page).getByText(/saved|updated/i)).toBeVisible()
  await expect(page).toHaveURL(questionUrl(worksheet.id, question.id))
  expect(posts.count).toBe(1)

  // The request body holds the new labels and the options key.
  expect(posts.bodies[0]).toContain('Choice One')
  expect(posts.bodies[0]).toContain('Choice Three')
  expect(posts.bodies[0]).toContain('options')

  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const body = await res.json()
  // The labels and the correct marks changed in place. The count and
  // the order stay unchanged.
  expect(body.options).toMatchObject([
    { label: 'Choice One', position: 1, isCorrect: false },
    { label: 'Option B', position: 2, isCorrect: false },
    { label: 'Choice Three', position: 3, isCorrect: true },
  ])
})

test('shows the option rows pre-filled with the labels and the correct mark for a single choice question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Choice Options Prefill')
  const worksheet = await createWorksheet(
    context,
    'Edit Choice Options Prefill Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'single_choice',
    promptText: 'E2E Choice Edit Options Prefill Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
      { label: 'Option C', position: 3, isCorrect: false },
    ],
  })

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)

  const rows = page.getByTestId('option-row')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0).getByLabel('Option label')).toHaveValue('Option A')
  await expect(rows.nth(1).getByLabel('Option label')).toHaveValue('Option B')
  await expect(rows.nth(2).getByLabel('Option label')).toHaveValue('Option C')

  // Exactly the first option carries the correct mark.
  await expect(rows.nth(0).getByLabel('Correct')).toBeChecked()
  await expect(rows.nth(1).getByLabel('Correct')).not.toBeChecked()
  await expect(rows.nth(2).getByLabel('Correct')).not.toBeChecked()
})

test('rejects an empty option label without sending a request for a single choice question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Choice Empty Option')
  const worksheet = await createWorksheet(
    context,
    'Edit Choice Empty Option Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'single_choice',
    promptText: 'E2E Choice Edit Empty Option Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
    ],
  })
  const posts = await trackPostBodies(page)

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await page.getByTestId('option-row').nth(1).getByLabel('Option label').fill('')
  await submitButton(page).click()

  await expect(page.getByText(/enter an option label/i)).toBeVisible()
  await expect(submitButton(page)).toBeEnabled()
  expect(posts.count).toBe(0)
})

test('updates the option labels and the correct mark of a single choice question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Choice Options')
  const worksheet = await createWorksheet(
    context,
    'Edit Choice Options Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'single_choice',
    promptText: 'E2E Choice Edit Options Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
      { label: 'Option C', position: 3, isCorrect: false },
    ],
  })
  const posts = await trackPostBodies(page)

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  const rows = page.getByTestId('option-row')
  await rows.nth(0).getByLabel('Option label').fill('Choice One')
  await rows.nth(2).getByLabel('Option label').fill('Choice Three')
  // The correct mark moves from the first to the third option.
  await rows.nth(2).getByLabel('Correct').check()
  await submitButton(page).click()

  await expect(toasterList(page).getByText(/saved|updated/i)).toBeVisible()
  await expect(page).toHaveURL(questionUrl(worksheet.id, question.id))
  expect(posts.count).toBe(1)

  // The request body holds the new labels and the options key.
  expect(posts.bodies[0]).toContain('Choice One')
  expect(posts.bodies[0]).toContain('Choice Three')
  expect(posts.bodies[0]).toContain('options')

  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const body = await res.json()
  // The labels and the correct mark changed in place. The count and
  // the order stay unchanged.
  expect(body.options).toMatchObject([
    { label: 'Choice One', position: 1, isCorrect: false },
    { label: 'Option B', position: 2, isCorrect: false },
    { label: 'Choice Three', position: 3, isCorrect: true },
  ])
})

test('updates the answer label and the expected answer of a short text question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Short Slots')
  const worksheet = await createWorksheet(
    context,
    'Edit Short Slots Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'short_text',
    promptText: 'E2E Short Edit Slots Prompt',
    answerSlots: [
      { slotIndex: 1, slotLabel: 'Answer', expectedAnswer: 'four' },
    ],
  })

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)

  const row = page.getByTestId('answer-slot-row')
  await expect(row).toHaveCount(1)
  await expect(row.getByLabel('Answer label')).toHaveValue('Answer')
  await expect(row.getByLabel('Expected answer')).toHaveValue('four')

  await row.getByLabel('Answer label').fill('First answer')
  await row.getByLabel('Expected answer').fill('ten')
  await submitButton(page).click()

  await expect(toasterList(page).getByText(/saved|updated/i)).toBeVisible()
  await expect(page).toHaveURL(questionUrl(worksheet.id, question.id))

  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body.answerSlots).toMatchObject([
    { slotLabel: 'First answer', expectedAnswer: 'ten' },
  ])
})

test('updates the slot labels and the expected answers of a multi text question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Multi Slots')
  const worksheet = await createWorksheet(
    context,
    'Edit Multi Slots Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'multi_text',
    promptText: 'E2E Multi Edit Slots Prompt',
    answerSlots: [
      { slotIndex: 1, slotLabel: 'Slot One', expectedAnswer: 'four' },
      { slotIndex: 2, slotLabel: 'Slot Two', expectedAnswer: 'nine' },
    ],
  })
  const posts = await trackPostBodies(page)

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)

  // The slot rows come pre-filled with the current values.
  const rows = page.getByTestId('answer-slot-row')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0).getByLabel('Answer label')).toHaveValue('Slot One')
  await expect(rows.nth(0).getByLabel('Expected answer')).toHaveValue('four')
  await expect(rows.nth(1).getByLabel('Answer label')).toHaveValue('Slot Two')
  await expect(rows.nth(1).getByLabel('Expected answer')).toHaveValue('nine')

  await rows.nth(0).getByLabel('Answer label').fill('First')
  await rows.nth(0).getByLabel('Expected answer').fill('ten')
  await rows.nth(1).getByLabel('Answer label').fill('Second')
  await rows.nth(1).getByLabel('Expected answer').fill('twelve')
  await submitButton(page).click()

  await expect(toasterList(page).getByText(/saved|updated/i)).toBeVisible()
  await expect(page).toHaveURL(questionUrl(worksheet.id, question.id))
  expect(posts.count).toBe(1)

  // The request body holds the new label and answer of both slots.
  expect(posts.bodies[0]).toContain('First')
  expect(posts.bodies[0]).toContain('ten')
  expect(posts.bodies[0]).toContain('twelve')

  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body.answerSlots).toMatchObject([
    { slotLabel: 'First', expectedAnswer: 'ten' },
    { slotLabel: 'Second', expectedAnswer: 'twelve' },
  ])
})

test('shows the form instead of the note for a multiple choice question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Other Type')
  const worksheet = await createWorksheet(context, 'Edit Other Type Worksheet')
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'multiple_choice',
    promptText: 'E2E Edit Other Type Prompt',
    options: [{ label: 'Option A', position: 1, isCorrect: true }],
  })

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)

  // All four types have a form now, so the note must be gone.
  await expect(page.getByText(/separate issue/i)).toHaveCount(0)
  await expect(submitButton(page)).toBeVisible()
})

test('loads and updates the answer format and field size of a short text question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Short Metadata')
  const worksheet = await createWorksheet(
    context,
    'Edit Short Metadata Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'short_text',
    promptText: 'E2E Short Metadata Edit Prompt',
    answerSlots: [
      {
        slotIndex: 1,
        slotLabel: 'Answer',
        expectedAnswer: 'four',
        answerFormat: 'number',
        fieldSize: 'large',
      },
    ],
  })

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)

  const row = page.getByTestId('answer-slot-row')
  const answerFormat = row.getByRole('combobox', {
    name: /answer format/i,
  })
  const fieldSize = row.getByRole('combobox', { name: /field size/i })
  await expect(answerFormat).toHaveValue('number')
  await expect(fieldSize).toHaveValue('large')

  await answerFormat.selectOption('text')
  await fieldSize.selectOption('small')
  await submitButton(page).click()

  await expect(toasterList(page).getByText(/saved|updated/i)).toBeVisible()
  await expect(page).toHaveURL(questionUrl(worksheet.id, question.id))

  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body.answerSlots).toMatchObject([
    { slotIndex: 1, answerFormat: 'text', fieldSize: 'small' },
  ])
})

test('loads and updates the answer format and field size of each multi text answer slot', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Multi Metadata')
  const worksheet = await createWorksheet(
    context,
    'Edit Multi Metadata Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'multi_text',
    promptText: 'E2E Multi Metadata Edit Prompt',
    answerSlots: [
      {
        slotIndex: 1,
        slotLabel: 'Slot One',
        expectedAnswer: 'four',
        answerFormat: 'number',
        fieldSize: 'small',
      },
      {
        slotIndex: 2,
        slotLabel: 'Slot Two',
        expectedAnswer: 'nine',
        answerFormat: 'text',
        fieldSize: 'large',
      },
    ],
  })

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)

  const rows = page.getByTestId('answer-slot-row')
  await expect(rows).toHaveCount(2)
  await expect(
    rows.nth(0).getByRole('combobox', { name: /answer format/i }),
  ).toHaveValue('number')
  await expect(
    rows.nth(0).getByRole('combobox', { name: /field size/i }),
  ).toHaveValue('small')
  await expect(
    rows.nth(1).getByRole('combobox', { name: /answer format/i }),
  ).toHaveValue('text')
  await expect(
    rows.nth(1).getByRole('combobox', { name: /field size/i }),
  ).toHaveValue('large')

  await rows
    .nth(0)
    .getByRole('combobox', { name: /answer format/i })
    .selectOption('text')
  await rows
    .nth(0)
    .getByRole('combobox', { name: /field size/i })
    .selectOption('large')
  await rows
    .nth(1)
    .getByRole('combobox', { name: /answer format/i })
    .selectOption('number')
  await rows
    .nth(1)
    .getByRole('combobox', { name: /field size/i })
    .selectOption('small')
  await submitButton(page).click()

  await expect(toasterList(page).getByText(/saved|updated/i)).toBeVisible()
  await expect(page).toHaveURL(questionUrl(worksheet.id, question.id))

  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body.answerSlots).toMatchObject([
    { slotIndex: 1, answerFormat: 'text', fieldSize: 'large' },
    { slotIndex: 2, answerFormat: 'number', fieldSize: 'small' },
  ])
})

// The option rows of the edit form.
function optionRows(page: Page) {
  return page.getByTestId('option-row')
}

// The add option button of the edit form.
function addOptionButton(page: Page) {
  return page.getByRole('button', { name: /add option/i })
}

// The remove button of one option row.
function removeOptionButton(page: Page, index: number) {
  return optionRows(page).nth(index).getByRole('button', { name: /remove/i })
}

// Fills the label of one option row.
async function fillOption(page: Page, index: number, label: string) {
  await optionRows(page).nth(index).getByLabel(/option label/i).fill(label)
}

test('adds an option to a single choice question and saves it', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Add Option')
  const worksheet = await createWorksheet(context, 'Edit Add Option Worksheet')
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'single_choice',
    promptText: 'E2E Add Option Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
    ],
  })

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await expect(optionRows(page)).toHaveCount(2)
  await expect(addOptionButton(page)).toBeVisible()
  await addOptionButton(page).click()
  await expect(optionRows(page)).toHaveCount(3)
  await fillOption(page, 2, 'Option C')
  await submitButton(page).click()

  await expect(toasterList(page).getByText(/saved|updated/i)).toBeVisible()
  await expect(page).toHaveURL(questionUrl(worksheet.id, question.id))

  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body.options).toMatchObject([
    { label: 'Option A', position: 1, isCorrect: true },
    { label: 'Option B', position: 2, isCorrect: false },
    { label: 'Option C', position: 3, isCorrect: false },
  ])
})

test('retries an option add after a position error without duplicate options', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Add Option Retry')
  const worksheet = await createWorksheet(
    context,
    'Edit Add Option Retry Worksheet',
  )
  await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'short_text',
    promptText: 'E2E Retry Blocker',
    answerSlots: [{ slotIndex: 1 }],
  })
  const question = await createQuestion(context, worksheet.id, {
    position: 2,
    questionType: 'single_choice',
    promptText: 'E2E Add Option Retry Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
    ],
  })

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await addOptionButton(page).click()
  await fillOption(page, 2, 'Option C')
  await positionField(page).fill('1')
  await submitButton(page).click()

  await expect(page.getByText(/position already in use/i)).toBeVisible()
  await expect(page).toHaveURL(editUrl(worksheet.id, question.id))

  const questionUrlPath = `${API_URL}/api/v1/worksheets/${worksheet.id}/questions/${question.id}`
  let res = await context.request.get(questionUrlPath, {
    headers: { Origin: ADMIN_URL },
  })
  expect((await res.json()).options).toHaveLength(2)

  await positionField(page).fill('2')
  await submitButton(page).click()
  await expect(toasterList(page).getByText(/saved|updated/i)).toBeVisible()
  await expect(page).toHaveURL(questionUrl(worksheet.id, question.id))

  res = await context.request.get(questionUrlPath, {
    headers: { Origin: ADMIN_URL },
  })
  const body = await res.json()
  expect(body.options).toHaveLength(3)
  expect(body.options).toMatchObject([
    { label: 'Option A', position: 1, isCorrect: true },
    { label: 'Option B', position: 2, isCorrect: false },
    { label: 'Option C', position: 3, isCorrect: false },
  ])
})

test('removes an option from a multiple choice question and saves it', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Remove Option')
  const worksheet = await createWorksheet(
    context,
    'Edit Remove Option Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'multiple_choice',
    promptText: 'E2E Remove Option Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
      { label: 'Option C', position: 3, isCorrect: true },
    ],
  })

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await expect(optionRows(page)).toHaveCount(3)
  const remove = removeOptionButton(page, 2)
  await expect(remove).toBeVisible()
  await remove.click()
  await expect(optionRows(page)).toHaveCount(2)
  await submitButton(page).click()

  await expect(toasterList(page).getByText(/saved|updated/i)).toBeVisible()
  await expect(page).toHaveURL(questionUrl(worksheet.id, question.id))

  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions/${question.id}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body.options).toHaveLength(2)
  expect(body.options).toMatchObject([
    { label: 'Option A', position: 1, isCorrect: true },
    { label: 'Option B', position: 2, isCorrect: false },
  ])
})

test('keeps the minimum and maximum option limits on the edit form', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Option Limits')
  const worksheet = await createWorksheet(
    context,
    'Edit Option Limits Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'single_choice',
    promptText: 'E2E Option Limits Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
    ],
  })

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await expect(optionRows(page)).toHaveCount(2)
  const removeButtons = page.getByRole('button', { name: /remove/i })
  await expect(removeButtons.first()).toBeVisible()
  await expect(removeButtons.first()).toBeDisabled()

  for (let count = 3; count <= 20; count++) {
    await addOptionButton(page).click()
    await expect(optionRows(page)).toHaveCount(count)
  }
  await expect(addOptionButton(page)).toBeDisabled()
})

test('rejects an empty option label on a newly added option', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit New Option Empty')
  const worksheet = await createWorksheet(
    context,
    'Edit New Option Empty Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'single_choice',
    promptText: 'E2E New Option Empty Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
    ],
  })

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await expect(addOptionButton(page)).toBeVisible()
  await addOptionButton(page).click()
  await expect(optionRows(page)).toHaveCount(3)
  await fillOption(page, 2, '')
  await submitButton(page).click()

  await expect(page.getByText(/enter an option label/i)).toBeVisible()
  await expect(page).toHaveURL(editUrl(worksheet.id, question.id))
})

test('clears the correct mark and shows an error when removing the correct option', async ({
  context,
  page,
}) => {
  await signUp(context, 'Edit Remove Correct')
  const worksheet = await createWorksheet(
    context,
    'Edit Remove Correct Worksheet',
  )
  const question = await createQuestion(context, worksheet.id, {
    position: 1,
    questionType: 'single_choice',
    promptText: 'E2E Remove Correct Prompt',
    options: [
      { label: 'Option A', position: 1, isCorrect: true },
      { label: 'Option B', position: 2, isCorrect: false },
      { label: 'Option C', position: 3, isCorrect: false },
    ],
  })

  await page.goto(editUrl(worksheet.id, question.id))
  await waitForHydration(page)
  await expect(optionRows(page)).toHaveCount(3)
  const remove = removeOptionButton(page, 0)
  await expect(remove).toBeVisible()
  await remove.click()
  await expect(optionRows(page)).toHaveCount(2)
  await expect(optionRows(page).nth(0).getByLabel('Correct')).not.toBeChecked()
  await submitButton(page).click()

  await expect(
    page.getByText(/mark exactly one option as correct|exactly one/i),
  ).toBeVisible()
  await expect(page).toHaveURL(editUrl(worksheet.id, question.id))
})
