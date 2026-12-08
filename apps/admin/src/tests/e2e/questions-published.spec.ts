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

// Publishes one worksheet through the API with the session of the
// context, so the add question page runs against a published state.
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

// The add question page of one worksheet.
function questionsUrl(worksheetId: string) {
  return `/worksheets/${worksheetId}/questions/new`
}

// The prompt field of the active form. The label is the anchor.
function promptField(page: Page) {
  return page.getByLabel(/prompt/i)
}

// The submit button of the active form.
function submitButton(page: Page) {
  return page.getByRole('button', { name: /add question/i })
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

// Opens the single choice tab and waits for the form to mount. The
// tab click needs a hydrated page, else the switch never happens.
// The two initial options are the mount signal of the form.
async function openSingleChoiceTab(page: Page) {
  await waitForHydration(page)
  await page.getByRole('tab', { name: /single choice/i }).click()
  await expect(page.getByTestId('option-row')).toHaveCount(2)
  await waitForHydration(page)
}

test('shows the API message when a published worksheet blocks a short text question create', async ({
  context,
  page,
}) => {
  await signUp(context, 'Blocked Short User')
  const worksheet = await createWorksheet(context, 'Blocked Short Worksheet')
  await publishWorksheet(context, worksheet.id)

  await page.goto(questionsUrl(worksheet.id))
  await waitForHydration(page)
  await promptField(page).fill('E2E Blocked Short Prompt')
  await submitButton(page).click()

  // The API answers 400 with its own message, and the page shows it
  // instead of the generic wording.
  await expect(
    page.getByText(/published and its questions cannot change/i),
  ).toBeVisible()
  await expect(page).toHaveURL(questionsUrl(worksheet.id))
  await expect(promptField(page)).toHaveValue('E2E Blocked Short Prompt')
})

test('shows the API message when a published worksheet blocks a single choice question create', async ({
  context,
  page,
}) => {
  await signUp(context, 'Blocked Choice User')
  const worksheet = await createWorksheet(context, 'Blocked Choice Worksheet')
  await publishWorksheet(context, worksheet.id)

  await page.goto(questionsUrl(worksheet.id))
  await openSingleChoiceTab(page)
  await promptField(page).fill('E2E Blocked Choice Prompt')
  const rows = page.getByTestId('option-row')
  await rows.nth(0).getByLabel('Option label').fill('Option A')
  await rows.nth(1).getByLabel('Option label').fill('Option B')
  await rows.nth(0).getByLabel('Correct').check()
  await submitButton(page).click()

  // The API answers 400 with its own message, and the page shows it
  // instead of the generic wording.
  await expect(
    page.getByText(/published and its questions cannot change/i),
  ).toBeVisible()
  await expect(page).toHaveURL(questionsUrl(worksheet.id))
  await expect(promptField(page)).toHaveValue('E2E Blocked Choice Prompt')
})
