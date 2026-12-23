import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'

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

// Opens the multi text tab of the add question page.
function multiTextTab(page: Page) {
  return page.getByRole('tab', { name: /multi text/i })
}

// One row of the multi text slot list. The testid is the anchor,
// because a row holds two inputs and the row index matters.
function slotRows(page: Page) {
  return page.getByTestId('answer-slot-row')
}

// The add slot button of the multi text form. The name is distinct
// from the submit button, which also contains "add".
function addSlotButton(page: Page) {
  return page.getByRole('button', { name: /add slot/i })
}

// Fills the optional label and expected answer of one slot row.
async function fillSlot(
  page: Page,
  index: number,
  label: string,
  expectedAnswer: string,
) {
  const row = slotRows(page).nth(index)
  await row.getByLabel(/answer label/i).fill(label)
  await row.getByLabel(/expected answer/i).fill(expectedAnswer)
}

// Opens the multi text tab and waits for the form to mount. The tab
// click needs a hydrated page, else the switch never happens.
async function openMultiTextTab(page: Page) {
  await waitForHydration(page)
  await multiTextTab(page).click()
  await waitForHydration(page)
}

// Creates one short text question through the API with the session
// of the context. Returns the created row so a test can use the id.
async function createQuestion(
  context: BrowserContext,
  worksheetId: string,
  position: number,
) {
  const res = await context.request.post(
    `${API_URL}/api/v1/worksheets/${worksheetId}/questions`,
    {
      headers: { Origin: ADMIN_URL },
      data: {
        position,
        questionType: 'short_text',
        promptText: `API prompt ${position}`,
        points: 1,
        answerSlots: [{ slotIndex: 1 }],
      },
    },
  )
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; position: number }
}

// The add question page of one worksheet.
function questionsUrl(worksheetId: string) {
  return `/worksheets/${worksheetId}/questions/new`
}

// The prompt field of the short text form. The label is the anchor.
function promptField(page: Page) {
  return page.getByLabel(/prompt/i)
}

// The submit button of the form. The name is free within these
// four verbs.
function submitButton(page: Page) {
  return page.getByRole('button', { name: /add question|create|save|submit/i })
}

// Watches the POST requests the browser makes, with an optional delay
// per request. The devtools pipe /__tsd is not traffic, so it is not
// counted. The server function POSTs from the server side.
async function trackPosts(page: Page, delayMs = 0) {
  let count = 0
  await page.route('**/*', async (route) => {
    const request = route.request()
    const isTraffic =
      request.method() === 'POST' && !request.url().includes('/__tsd/')
    if (!isTraffic) {
      await route.continue()
      return
    }
    count += 1
    if (delayMs > 0) {
      await page.waitForTimeout(delayMs)
    }
    await route.continue()
  })
  return {
    get count() {
      return count
    },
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

test('shows the four question type tabs with short text active', async ({
  context,
  page,
}) => {
  await signUp(context, 'Tabs User')
  const worksheet = await createWorksheet(context, 'Tabs Worksheet')

  await page.goto(questionsUrl(worksheet.id))

  const tabs = page.getByRole('tab')
  await expect(tabs).toHaveCount(4)
  await expect(tabs.nth(0)).toHaveAccessibleName(/short text/i)
  await expect(tabs.nth(1)).toHaveAccessibleName(/multi text/i)
  await expect(tabs.nth(2)).toHaveAccessibleName(/single choice/i)
  await expect(tabs.nth(3)).toHaveAccessibleName(/multiple choice/i)
  await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true')
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'false')
  await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'false')
  await expect(tabs.nth(3)).toHaveAttribute('aria-selected', 'false')
})

test('rejects an empty prompt without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Empty Prompt')
  const worksheet = await createWorksheet(context, 'Empty Prompt Worksheet')
  const posts = await trackPosts(page)

  await page.goto(questionsUrl(worksheet.id))
  await waitForHydration(page)
  await submitButton(page).click()

  await expect(
    page.getByText(/required|cannot be empty|enter a prompt/i),
  ).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('creates a short text question, confirms with a toast, and redirects to the worksheet page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Question Happy')
  const worksheet = await createWorksheet(context, 'Happy Worksheet')

  await page.goto(questionsUrl(worksheet.id))
  await waitForHydration(page)
  await promptField(page).fill('E2E Short Text Prompt')
  await submitButton(page).click()

  await expect(page.getByText(/question.*created/i)).toBeVisible()
  await expect(page).toHaveURL(`/worksheets/${worksheet.id}`)

  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body.questions).toHaveLength(1)
  expect(body.questions[0]).toMatchObject({
    questionType: 'short_text',
    promptText: 'E2E Short Text Prompt',
    points: 1,
    position: 1,
  })
  expect(body.questions[0].answerSlots).toHaveLength(1)
})

test('disables the submit button and sends only one request during a double submit', async ({
  context,
  page,
}) => {
  await signUp(context, 'Question Double')
  const worksheet = await createWorksheet(context, 'Double Worksheet')
  const posts = await trackPosts(page, 750)

  await page.goto(questionsUrl(worksheet.id))
  await waitForHydration(page)
  await promptField(page).fill('E2E Double Prompt')
  const button = submitButton(page)

  // Two clicks in the same tick, before React re-renders with
  // disabled. The isSubmitting guard, not the state, blocks the second.
  await button.evaluate((el) => {
    const target = el as HTMLButtonElement
    target.click()
    target.click()
  })

  await expect(button).toBeDisabled()
  await expect(page.getByTestId('add-question-spinner')).toBeVisible()
  await expect(page).toHaveURL(`/worksheets/${worksheet.id}`)
  expect(posts.count).toBe(1)
})

test('shows a generic error and keeps the form values when the request fails', async ({
  context,
  page,
}) => {
  await signUp(context, 'Question Offline')
  const worksheet = await createWorksheet(context, 'Offline Worksheet')
  await abortPosts(page)

  await page.goto(questionsUrl(worksheet.id))
  await waitForHydration(page)
  await promptField(page).fill('E2E Offline Prompt')
  await submitButton(page).click()

  await expect(
    page.getByText(/failed|error|unavailable|try again/i),
  ).toBeVisible()
  await expect(promptField(page)).toHaveValue('E2E Offline Prompt')
  await expect(page).toHaveURL(questionsUrl(worksheet.id))
})

test('shows a clear message when the points field is cleared, without a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Question Cleared Points')
  const worksheet = await createWorksheet(context, 'Cleared Points Worksheet')
  const posts = await trackPosts(page)

  await page.goto(questionsUrl(worksheet.id))
  await waitForHydration(page)
  await promptField(page).fill('E2E Cleared Points Prompt')
  await page.getByLabel(/points/i).fill('')
  await submitButton(page).click()

  await expect(page.getByText('Enter a number.')).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('appends after the last position when a delete left a gap', async ({
  context,
  page,
}) => {
  await signUp(context, 'Question Gap')
  const worksheet = await createWorksheet(context, 'Gap Worksheet')

  await createQuestion(context, worksheet.id, 1)
  const second = await createQuestion(context, worksheet.id, 2)
  await createQuestion(context, worksheet.id, 3)
  const deleteRes = await context.request.delete(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions/${second.id}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(deleteRes.status()).toBe(204)

  await page.goto(questionsUrl(worksheet.id))
  await waitForHydration(page)
  await promptField(page).fill('E2E Gap Prompt')
  await submitButton(page).click()

  await expect(page.getByText(/question.*created/i)).toBeVisible()

  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions`,
    { headers: { Origin: ADMIN_URL } },
  )
  const body = await res.json()
  expect(body.questions).toHaveLength(3)
  expect(body.questions.at(-1)).toMatchObject({
    promptText: 'E2E Gap Prompt',
    position: 4,
  })
})

test('rejects an empty prompt on the multi text tab without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Multi Empty Prompt')
  const worksheet = await createWorksheet(context, 'Multi Empty Worksheet')
  const posts = await trackPosts(page)

  await page.goto(questionsUrl(worksheet.id))
  await openMultiTextTab(page)
  await submitButton(page).click()

  await expect(page.getByText(/enter a prompt/i)).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('keeps the last answer slot when the remove action runs', async ({
  context,
  page,
}) => {
  await signUp(context, 'Multi Last Slot')
  const worksheet = await createWorksheet(context, 'Multi Last Slot Worksheet')

  await page.goto(questionsUrl(worksheet.id))
  await openMultiTextTab(page)

  await expect(slotRows(page)).toHaveCount(1)
  await addSlotButton(page).click()
  await expect(slotRows(page)).toHaveCount(2)

  await page
    .getByRole('button', { name: /remove/i })
    .last()
    .click()
  await expect(slotRows(page)).toHaveCount(1)

  // The last slot must stay. The remove control gives no way to drop it.
  await expect(page.getByRole('button', { name: /remove/i })).toBeDisabled()
  await expect(slotRows(page)).toHaveCount(1)
})

test('keeps the first answer slot values when the remove action runs', async ({
  context,
  page,
}) => {
  await signUp(context, 'Multi Mid Remove')
  const worksheet = await createWorksheet(context, 'Multi Mid Remove Worksheet')

  await page.goto(questionsUrl(worksheet.id))
  await openMultiTextTab(page)

  await expect(slotRows(page)).toHaveCount(1)
  await addSlotButton(page).click()
  await expect(slotRows(page)).toHaveCount(2)
  await fillSlot(page, 0, 'First Label', 'First Answer')
  await fillSlot(page, 1, 'Second Label', 'Second Answer')

  await page
    .getByRole('button', { name: /remove/i })
    .first()
    .click()
  await expect(slotRows(page)).toHaveCount(1)

  // The remove shifts the form state. The remaining row must show
  // the shifted values, not the stale nodes of the removed row.
  await expect(
    slotRows(page)
      .nth(0)
      .getByLabel(/answer label/i),
  ).toHaveValue('Second Label')
  await expect(
    slotRows(page)
      .nth(0)
      .getByLabel(/expected answer/i),
  ).toHaveValue('Second Answer')
})

test('stops at ten answer slots when the add action runs', async ({
  context,
  page,
}) => {
  await signUp(context, 'Multi Max Slots')
  const worksheet = await createWorksheet(context, 'Multi Max Slots Worksheet')

  await page.goto(questionsUrl(worksheet.id))
  await openMultiTextTab(page)

  for (let i = 0; i < 9; i += 1) {
    await addSlotButton(page).click()
  }
  await expect(slotRows(page)).toHaveCount(10)

  // The add control gives no way to grow past ten slots.
  await expect(addSlotButton(page)).toBeDisabled()
  await expect(slotRows(page)).toHaveCount(10)
})

test('creates a multi text question with three slots, confirms with a toast, and redirects to the worksheet page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Multi Happy')
  const worksheet = await createWorksheet(context, 'Multi Happy Worksheet')

  await page.goto(questionsUrl(worksheet.id))
  await openMultiTextTab(page)
  await promptField(page).fill('E2E Multi Text Prompt')
  await fillSlot(page, 0, 'Label 1', 'Answer 1')

  await addSlotButton(page).click()
  await addSlotButton(page).click()
  await fillSlot(page, 1, 'Label 2', 'Answer 2')
  await fillSlot(page, 2, 'Label 3', 'Answer 3')

  await submitButton(page).click()

  await expect(page.getByText(/question.*created/i)).toBeVisible()
  await expect(page).toHaveURL(`/worksheets/${worksheet.id}`)

  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body.questions).toHaveLength(1)
  expect(body.questions[0]).toMatchObject({
    questionType: 'multi_text',
    promptText: 'E2E Multi Text Prompt',
    points: 1,
    position: 1,
  })
  expect(body.questions[0].answerSlots).toMatchObject([
    { slotIndex: 1, slotLabel: 'Label 1', expectedAnswer: 'Answer 1' },
    { slotIndex: 2, slotLabel: 'Label 2', expectedAnswer: 'Answer 2' },
    { slotIndex: 3, slotLabel: 'Label 3', expectedAnswer: 'Answer 3' },
  ])
})

test('disables the submit button and sends only one request during a multi text double submit', async ({
  context,
  page,
}) => {
  await signUp(context, 'Multi Double')
  const worksheet = await createWorksheet(context, 'Multi Double Worksheet')
  const posts = await trackPosts(page, 750)

  await page.goto(questionsUrl(worksheet.id))
  await openMultiTextTab(page)
  await promptField(page).fill('E2E Multi Double Prompt')
  const button = submitButton(page)

  // Two clicks in the same tick, before React re-renders with
  // disabled. The isSubmitting guard, not the state, blocks the second.
  await button.evaluate((el) => {
    const target = el as HTMLButtonElement
    target.click()
    target.click()
  })

  await expect(button).toBeDisabled()
  await expect(page.getByTestId('add-question-spinner')).toBeVisible()
  await expect(page).toHaveURL(`/worksheets/${worksheet.id}`)
  expect(posts.count).toBe(1)
})

test('shows a generic error and keeps the multi text values when the request fails', async ({
  context,
  page,
}) => {
  await signUp(context, 'Multi Offline')
  const worksheet = await createWorksheet(context, 'Multi Offline Worksheet')
  await abortPosts(page)

  await page.goto(questionsUrl(worksheet.id))
  await openMultiTextTab(page)
  await promptField(page).fill('E2E Multi Offline Prompt')
  await fillSlot(page, 0, 'Offline Label', 'Offline Answer')
  await submitButton(page).click()

  await expect(
    page.getByText(/failed|error|unavailable|try again/i),
  ).toBeVisible()
  await expect(promptField(page)).toHaveValue('E2E Multi Offline Prompt')
  await expect(
    slotRows(page)
      .nth(0)
      .getByLabel(/answer label/i),
  ).toHaveValue('Offline Label')
  await expect(
    slotRows(page)
      .nth(0)
      .getByLabel(/expected answer/i),
  ).toHaveValue('Offline Answer')
  await expect(page).toHaveURL(questionsUrl(worksheet.id))
})

// Opens the single choice tab of the add question page.
function singleChoiceTab(page: Page) {
  return page.getByRole('tab', { name: /single choice/i })
}

// One row of the single choice option list. The testid is the anchor,
// because a row holds an input and a radio and the row index matters.
function optionRows(page: Page) {
  return page.getByTestId('option-row')
}

// The add option button of the single choice form. The name is
// distinct from the submit button, which also contains "add".
function addOptionButton(page: Page) {
  return page.getByRole('button', { name: /add option/i })
}

// Fills the label of one option row.
async function fillOption(page: Page, index: number, label: string) {
  const row = optionRows(page).nth(index)
  await row.getByLabel(/option label/i).fill(label)
}

// Marks one option as the correct answer with its radio.
async function markOptionCorrect(page: Page, index: number) {
  await optionRows(page)
    .nth(index)
    .getByLabel(/correct/i)
    .check()
}

// Opens the single choice tab and waits for the form to mount. The
// tab click needs a hydrated page, else the switch never happens.
// The two initial options are the mount signal of the form.
async function openSingleChoiceTab(page: Page) {
  await waitForHydration(page)
  await singleChoiceTab(page).click()
  await expect(optionRows(page)).toHaveCount(2)
  await waitForHydration(page)
}

test('rejects an empty prompt on the single choice tab without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Choice Empty Prompt')
  const worksheet = await createWorksheet(context, 'Choice Empty Worksheet')
  const posts = await trackPosts(page)

  await page.goto(questionsUrl(worksheet.id))
  await openSingleChoiceTab(page)
  await submitButton(page).click()

  await expect(page.getByText(/enter a prompt/i)).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('rejects a single choice submit with no correct option without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Choice No Correct')
  const worksheet = await createWorksheet(
    context,
    'Choice No Correct Worksheet',
  )
  const posts = await trackPosts(page)

  await page.goto(questionsUrl(worksheet.id))
  await openSingleChoiceTab(page)
  await promptField(page).fill('E2E Choice No Correct Prompt')
  await fillOption(page, 0, 'Option 1')
  await fillOption(page, 1, 'Option 2')
  await submitButton(page).click()

  await expect(
    page.getByText(/exactly one|mark one|select one|one correct/i),
  ).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('clears the correct option error when the user marks one option correct', async ({
  context,
  page,
}) => {
  await signUp(context, 'Choice Clear Correct')
  const worksheet = await createWorksheet(
    context,
    'Choice Clear Correct Worksheet',
  )
  const posts = await trackPosts(page)

  await page.goto(questionsUrl(worksheet.id))
  await openSingleChoiceTab(page)
  await promptField(page).fill('E2E Choice Clear Correct Prompt')
  await fillOption(page, 0, 'Option 1')
  await fillOption(page, 1, 'Option 2')
  await submitButton(page).click()

  await expect(
    page.getByText(/exactly one|mark one|select one|one correct/i),
  ).toBeVisible()

  // The message goes away with the radio click, not with the next
  // submit. The submit after the click then goes through.
  await markOptionCorrect(page, 0)
  await expect(
    page.getByText(/exactly one|mark one|select one|one correct/i),
  ).toBeHidden()

  await submitButton(page).click()
  await expect(page.getByText(/question.*created/i)).toBeVisible()
  await expect(page).toHaveURL(`/worksheets/${worksheet.id}`)
  expect(posts.count).toBe(1)
})

test('shows an inline error for an empty option label on the single choice tab', async ({
  context,
  page,
}) => {
  await signUp(context, 'Choice Empty Label')
  const worksheet = await createWorksheet(
    context,
    'Choice Empty Label Worksheet',
  )
  const posts = await trackPosts(page)

  await page.goto(questionsUrl(worksheet.id))
  await openSingleChoiceTab(page)
  await promptField(page).fill('E2E Choice Empty Label Prompt')
  await fillOption(page, 0, 'Option 1')
  await markOptionCorrect(page, 0)
  await submitButton(page).click()

  await expect(
    page.getByText(/enter.*label|label.*required|cannot be empty/i),
  ).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('keeps two options when the remove action runs on the single choice tab', async ({
  context,
  page,
}) => {
  await signUp(context, 'Choice Min Options')
  const worksheet = await createWorksheet(context, 'Choice Min Worksheet')

  await page.goto(questionsUrl(worksheet.id))
  await openSingleChoiceTab(page)

  await expect(optionRows(page)).toHaveCount(2)
  // The remove control gives no way to drop below two options.
  await expect(
    page.getByRole('button', { name: /remove/i }).first(),
  ).toBeDisabled()

  await addOptionButton(page).click()
  await expect(optionRows(page)).toHaveCount(3)

  await page
    .getByRole('button', { name: /remove/i })
    .first()
    .click()
  await expect(optionRows(page)).toHaveCount(2)
  await expect(
    page.getByRole('button', { name: /remove/i }).first(),
  ).toBeDisabled()
})

test('creates a single choice question with three options, confirms with a toast, and redirects to the worksheet page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Choice Happy')
  const worksheet = await createWorksheet(context, 'Choice Happy Worksheet')

  await page.goto(questionsUrl(worksheet.id))
  await openSingleChoiceTab(page)
  await promptField(page).fill('E2E Single Choice Prompt')
  await fillOption(page, 0, 'Option 1')
  await fillOption(page, 1, 'Option 2')

  await addOptionButton(page).click()
  await fillOption(page, 2, 'Option 3')
  await markOptionCorrect(page, 0)

  await submitButton(page).click()

  await expect(page.getByText(/question.*created/i)).toBeVisible()
  await expect(page).toHaveURL(`/worksheets/${worksheet.id}`)

  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body.questions).toHaveLength(1)
  expect(body.questions[0]).toMatchObject({
    questionType: 'single_choice',
    promptText: 'E2E Single Choice Prompt',
    points: 1,
    position: 1,
  })
  expect(body.questions[0].options).toHaveLength(3)
  expect(body.questions[0].options).toMatchObject([
    { label: 'Option 1', position: 1, isCorrect: true },
    { label: 'Option 2', position: 2, isCorrect: false },
    { label: 'Option 3', position: 3, isCorrect: false },
  ])
})

test('disables the submit button and sends only one request during a single choice double submit', async ({
  context,
  page,
}) => {
  await signUp(context, 'Choice Double')
  const worksheet = await createWorksheet(context, 'Choice Double Worksheet')
  const posts = await trackPosts(page, 750)

  await page.goto(questionsUrl(worksheet.id))
  await openSingleChoiceTab(page)
  await promptField(page).fill('E2E Choice Double Prompt')
  await fillOption(page, 0, 'Option 1')
  await fillOption(page, 1, 'Option 2')
  await markOptionCorrect(page, 0)
  const button = submitButton(page)

  // Two clicks in the same tick, before React re-renders with
  // disabled. The isSubmitting guard, not the state, blocks the second.
  await button.evaluate((el) => {
    const target = el as HTMLButtonElement
    target.click()
    target.click()
  })

  await expect(button).toBeDisabled()
  await expect(page.getByTestId('add-question-spinner')).toBeVisible()
  await expect(page).toHaveURL(`/worksheets/${worksheet.id}`)
  expect(posts.count).toBe(1)
})

test('shows a generic error and keeps the single choice values when the request fails', async ({
  context,
  page,
}) => {
  await signUp(context, 'Choice Offline')
  const worksheet = await createWorksheet(context, 'Choice Offline Worksheet')
  await abortPosts(page)

  await page.goto(questionsUrl(worksheet.id))
  await openSingleChoiceTab(page)
  await promptField(page).fill('E2E Choice Offline Prompt')
  await fillOption(page, 0, 'Offline Option 1')
  await fillOption(page, 1, 'Offline Option 2')
  await markOptionCorrect(page, 0)
  await submitButton(page).click()

  await expect(
    page.getByText(/failed|error|unavailable|try again/i),
  ).toBeVisible()
  await expect(promptField(page)).toHaveValue('E2E Choice Offline Prompt')
  await expect(
    optionRows(page)
      .nth(0)
      .getByLabel(/option label/i),
  ).toHaveValue('Offline Option 1')
  await expect(page).toHaveURL(questionsUrl(worksheet.id))
})

// Opens the multiple choice tab of the add question page.
function multipleChoiceTab(page: Page) {
  return page.getByRole('tab', { name: /multiple choice/i })
}

// Marks one option as correct with its checkbox. Multiple choice
// allows more than one correct option.
async function checkOptionCorrect(page: Page, index: number) {
  await optionRows(page)
    .nth(index)
    .getByLabel(/correct/i)
    .check()
}

// Opens the multiple choice tab and waits for the form to mount.
// The tab click needs a hydrated page, else the switch never
// happens. The two initial options are the mount signal of the form.
async function openMultipleChoiceTab(page: Page) {
  await waitForHydration(page)
  await multipleChoiceTab(page).click()
  await expect(optionRows(page)).toHaveCount(2)
  await waitForHydration(page)
}

test('rejects an empty prompt on the multiple choice tab without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Multiple Empty Prompt')
  const worksheet = await createWorksheet(context, 'Multiple Empty Worksheet')
  const posts = await trackPosts(page)

  await page.goto(questionsUrl(worksheet.id))
  await openMultipleChoiceTab(page)
  await submitButton(page).click()

  await expect(page.getByText(/enter a prompt/i)).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('rejects a multiple choice submit with no correct option without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Multiple No Correct')
  const worksheet = await createWorksheet(
    context,
    'Multiple No Correct Worksheet',
  )
  const posts = await trackPosts(page)

  await page.goto(questionsUrl(worksheet.id))
  await openMultipleChoiceTab(page)
  await promptField(page).fill('E2E Multiple No Correct Prompt')
  await fillOption(page, 0, 'Option 1')
  await fillOption(page, 1, 'Option 2')
  await submitButton(page).click()

  await expect(
    page.getByText(/at least one|mark one|select one|one correct/i),
  ).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('shows an inline error for an empty option label on the multiple choice tab', async ({
  context,
  page,
}) => {
  await signUp(context, 'Multiple Empty Label')
  const worksheet = await createWorksheet(
    context,
    'Multiple Empty Label Worksheet',
  )
  const posts = await trackPosts(page)

  await page.goto(questionsUrl(worksheet.id))
  await openMultipleChoiceTab(page)
  await promptField(page).fill('E2E Multiple Empty Label Prompt')
  await fillOption(page, 0, 'Option 1')
  await checkOptionCorrect(page, 0)
  await submitButton(page).click()

  await expect(
    page.getByText(/enter.*label|label.*required|cannot be empty/i),
  ).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('keeps two options when the remove action runs on the multiple choice tab', async ({
  context,
  page,
}) => {
  await signUp(context, 'Multiple Min Options')
  const worksheet = await createWorksheet(context, 'Multiple Min Worksheet')

  await page.goto(questionsUrl(worksheet.id))
  await openMultipleChoiceTab(page)

  await expect(optionRows(page)).toHaveCount(2)
  // The remove control gives no way to drop below two options.
  await expect(
    page.getByRole('button', { name: /remove/i }).first(),
  ).toBeDisabled()

  await addOptionButton(page).click()
  await expect(optionRows(page)).toHaveCount(3)

  await page
    .getByRole('button', { name: /remove/i })
    .first()
    .click()
  await expect(optionRows(page)).toHaveCount(2)
  await expect(
    page.getByRole('button', { name: /remove/i }).first(),
  ).toBeDisabled()
})

test('stops at twenty options when the add action runs on the multiple choice tab', async ({
  context,
  page,
}) => {
  await signUp(context, 'Multiple Max Options')
  const worksheet = await createWorksheet(context, 'Multiple Max Worksheet')

  await page.goto(questionsUrl(worksheet.id))
  await openMultipleChoiceTab(page)

  for (let i = 0; i < 18; i += 1) {
    await addOptionButton(page).click()
  }
  await expect(optionRows(page)).toHaveCount(20)

  // The add control gives no way to grow past twenty options.
  await expect(addOptionButton(page)).toBeDisabled()
  await expect(optionRows(page)).toHaveCount(20)
})

test('creates a multiple choice question with three options, confirms with a toast, and redirects to the worksheet page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Multiple Happy')
  const worksheet = await createWorksheet(context, 'Multiple Happy Worksheet')

  await page.goto(questionsUrl(worksheet.id))
  await openMultipleChoiceTab(page)
  await promptField(page).fill('E2E Multiple Choice Prompt')
  await fillOption(page, 0, 'Option 1')
  await fillOption(page, 1, 'Option 2')

  await addOptionButton(page).click()
  await fillOption(page, 2, 'Option 3')
  await checkOptionCorrect(page, 0)
  await checkOptionCorrect(page, 1)

  await submitButton(page).click()

  await expect(page.getByText(/question.*created/i)).toBeVisible()
  await expect(page).toHaveURL(`/worksheets/${worksheet.id}`)

  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body.questions).toHaveLength(1)
  expect(body.questions[0]).toMatchObject({
    questionType: 'multiple_choice',
    promptText: 'E2E Multiple Choice Prompt',
    points: 1,
    position: 1,
  })
  expect(body.questions[0].options).toHaveLength(3)
  expect(body.questions[0].options).toMatchObject([
    { label: 'Option 1', position: 1, isCorrect: true },
    { label: 'Option 2', position: 2, isCorrect: true },
    { label: 'Option 3', position: 3, isCorrect: false },
  ])
})

test('disables the submit button and sends only one request during a multiple choice double submit', async ({
  context,
  page,
}) => {
  await signUp(context, 'Multiple Double')
  const worksheet = await createWorksheet(context, 'Multiple Double Worksheet')
  const posts = await trackPosts(page, 750)

  await page.goto(questionsUrl(worksheet.id))
  await openMultipleChoiceTab(page)
  await promptField(page).fill('E2E Multiple Double Prompt')
  await fillOption(page, 0, 'Option 1')
  await fillOption(page, 1, 'Option 2')
  await checkOptionCorrect(page, 0)
  const button = submitButton(page)

  // Two clicks in the same tick, before React re-renders with
  // disabled. The isSubmitting guard, not the state, blocks the second.
  await button.evaluate((el) => {
    const target = el as HTMLButtonElement
    target.click()
    target.click()
  })

  await expect(button).toBeDisabled()
  await expect(page.getByTestId('add-question-spinner')).toBeVisible()
  await expect(page).toHaveURL(`/worksheets/${worksheet.id}`)
  expect(posts.count).toBe(1)
})

test('shows a generic error and keeps the multiple choice values when the request fails', async ({
  context,
  page,
}) => {
  await signUp(context, 'Multiple Offline')
  const worksheet = await createWorksheet(context, 'Multiple Offline Worksheet')
  await abortPosts(page)

  await page.goto(questionsUrl(worksheet.id))
  await openMultipleChoiceTab(page)
  await promptField(page).fill('E2E Multiple Offline Prompt')
  await fillOption(page, 0, 'Offline Option 1')
  await fillOption(page, 1, 'Offline Option 2')
  await checkOptionCorrect(page, 0)
  await submitButton(page).click()

  await expect(
    page.getByText(/failed|error|unavailable|try again/i),
  ).toBeVisible()
  await expect(promptField(page)).toHaveValue('E2E Multiple Offline Prompt')
  await expect(
    optionRows(page)
      .nth(0)
      .getByLabel(/option label/i),
  ).toHaveValue('Offline Option 1')
  await expect(page).toHaveURL(questionsUrl(worksheet.id))
})

test('shows the answer format and field size options with the default values on the add page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Text Slot Defaults')
  const worksheet = await createWorksheet(context, 'Text Slot Defaults Worksheet')

  await page.goto(questionsUrl(worksheet.id))
  await waitForHydration(page)

  const answerFormat = page.getByRole('combobox', {
    name: /answer format/i,
  })
  const fieldSize = page.getByRole('combobox', { name: /field size/i })
  await expect(answerFormat).toHaveValue('text')
  await expect(answerFormat.locator('option')).toHaveText([
    /text/i,
    /number/i,
  ])
  await expect(fieldSize).toHaveValue('medium')
  await expect(fieldSize.locator('option')).toHaveText([
    /small/i,
    /medium/i,
    /large/i,
  ])

  await openMultiTextTab(page)
  const rows = slotRows(page)
  const firstRow = rows.nth(0)
  await expect(
    firstRow.getByRole('combobox', { name: /answer format/i }),
  ).toHaveValue('text')
  await expect(
    firstRow.getByRole('combobox', { name: /field size/i }),
  ).toHaveValue('medium')

  await addSlotButton(page).click()
  await expect(rows).toHaveCount(2)
  const secondRow = rows.nth(1)
  await expect(
    secondRow.getByRole('combobox', { name: /answer format/i }),
  ).toHaveValue('text')
  await expect(
    secondRow.getByRole('combobox', { name: /field size/i }),
  ).toHaveValue('medium')
})

test('creates a short text question with the selected answer format and field size', async ({
  context,
  page,
}) => {
  await signUp(context, 'Short Slot Metadata')
  const worksheet = await createWorksheet(
    context,
    'Short Slot Metadata Worksheet',
  )

  await page.goto(questionsUrl(worksheet.id))
  await waitForHydration(page)
  await promptField(page).fill('E2E Short Metadata Prompt')
  await page
    .getByRole('combobox', { name: /answer format/i })
    .selectOption('number')
  await page
    .getByRole('combobox', { name: /field size/i })
    .selectOption('large')
  await submitButton(page).click()

  await expect(page.getByText(/question.*created/i)).toBeVisible()
  await expect(page).toHaveURL(`/worksheets/${worksheet.id}`)

  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body.questions).toHaveLength(1)
  expect(body.questions[0].answerSlots).toMatchObject([
    { slotIndex: 1, answerFormat: 'number', fieldSize: 'large' },
  ])
})

test('creates a multi text question with the selected answer format and field size for each slot', async ({
  context,
  page,
}) => {
  await signUp(context, 'Multi Slot Metadata')
  const worksheet = await createWorksheet(
    context,
    'Multi Slot Metadata Worksheet',
  )

  await page.goto(questionsUrl(worksheet.id))
  await openMultiTextTab(page)
  await promptField(page).fill('E2E Multi Metadata Prompt')

  const rows = slotRows(page)
  await rows
    .nth(0)
    .getByRole('combobox', { name: /answer format/i })
    .selectOption('number')
  await rows
    .nth(0)
    .getByRole('combobox', { name: /field size/i })
    .selectOption('small')
  await addSlotButton(page).click()
  await rows
    .nth(1)
    .getByRole('combobox', { name: /answer format/i })
    .selectOption('text')
  await rows
    .nth(1)
    .getByRole('combobox', { name: /field size/i })
    .selectOption('large')
  await submitButton(page).click()

  await expect(page.getByText(/question.*created/i)).toBeVisible()
  await expect(page).toHaveURL(`/worksheets/${worksheet.id}`)

  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body.questions).toHaveLength(1)
  expect(body.questions[0].answerSlots).toMatchObject([
    { slotIndex: 1, answerFormat: 'number', fieldSize: 'small' },
    { slotIndex: 2, answerFormat: 'text', fieldSize: 'large' },
  ])
})
