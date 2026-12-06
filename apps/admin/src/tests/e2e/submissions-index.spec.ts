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

// Submits the whole worksheet with no answers. An empty worksheet
// auto-grades, so the header ends with the status graded.
async function submitSubmission(
  context: BrowserContext,
  worksheetId: string,
  submissionId: string,
) {
  const res = await context.request.post(
    `${API_URL}/api/v1/worksheets/${worksheetId}/submissions/${submissionId}/submit`,
    { headers: { Origin: ADMIN_URL }, data: { questions: [] } },
  )
  expect(res.status()).toBe(200)
}

test('lists the worksheets of the user and links each title to its submissions page', async ({
  page,
}) => {
  await signUp(page.context(), 'Owner Dana')
  await createWorksheet(page.context(), 'History Quiz')
  await createWorksheet(page.context(), 'Science Quiz')

  await page.goto('/submissions')

  const table = page.getByRole('table')
  await expect(table).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /title/i }),
  ).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /created/i }),
  ).toBeVisible()
  await expect(table.getByRole('cell', { name: 'History Quiz' })).toBeVisible()
  await expect(table.getByRole('cell', { name: 'Science Quiz' })).toBeVisible()

  // The title opens the submissions page of that worksheet.
  await page.getByRole('link', { name: 'History Quiz' }).click()
  await expect(page).toHaveURL(/\/submissions\//)
  await expect(
    page.getByRole('heading', { name: 'History Quiz' }),
  ).toBeVisible()
  await expect(
    page.getByRole('table').getByRole('cell', { name: 'Science Quiz' }),
  ).toBeHidden()
})

test('lists the submissions of the worksheet with the submitter, status, and submitted date', async ({
  browser,
  page,
}) => {
  await signUp(page.context(), 'Owner Dana')
  const worksheet = await createWorksheet(page.context(), 'History Quiz')

  const learnerA = await browser.newContext()
  await signUp(learnerA, 'Learner Amy')
  await startSubmission(learnerA, worksheet.id)

  const learnerB = await browser.newContext()
  await signUp(learnerB, 'Learner Ben')
  const submissionB = await startSubmission(learnerB, worksheet.id)
  await submitSubmission(learnerB, worksheet.id, submissionB.id)

  await page.goto(`/submissions/${worksheet.id}`)

  await expect(
    page.getByRole('heading', { name: 'History Quiz' }),
  ).toBeVisible()
  const table = page.getByRole('table')
  await expect(
    table.getByRole('columnheader', { name: /submitter/i }),
  ).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /status/i }),
  ).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /submitted/i }),
  ).toBeVisible()

  const rowA = page.getByRole('row', { name: /Learner Amy/ })
  await expect(rowA).toBeVisible()
  await expect(rowA.getByText(/in.?progress/i)).toBeVisible()
  await expect(rowA.getByText('-')).toBeVisible()

  // The submitted date is a plain ISO prefix, like the created date
  // of the worksheets table. A run that crosses midnight UTC between
  // the submit and this check can show the date of yesterday.
  const day = 24 * 60 * 60 * 1000
  const now = Date.now()
  const dates = [now, now - day]
    .map((ms) => new Date(ms).toISOString().slice(0, 10))
    .join('|')
  const rowB = page.getByRole('row', { name: /Learner Ben/ })
  await expect(rowB).toBeVisible()
  await expect(rowB.getByText(/graded/i)).toBeVisible()
  await expect(rowB.getByText(new RegExp(dates))).toBeVisible()
})

test('shows only the submissions of the opened worksheet', async ({
  browser,
  page,
}) => {
  await signUp(page.context(), 'Owner Ivy')
  const worksheetA = await createWorksheet(page.context(), 'History Quiz')
  const worksheetB = await createWorksheet(page.context(), 'Science Quiz')

  const learnerA = await browser.newContext()
  await signUp(learnerA, 'Learner Amy')
  await startSubmission(learnerA, worksheetA.id)

  const learnerB = await browser.newContext()
  await signUp(learnerB, 'Learner Ben')
  await startSubmission(learnerB, worksheetB.id)

  await page.goto(`/submissions/${worksheetA.id}`)

  const table = page.getByRole('table')
  await expect(table.getByRole('cell', { name: 'Learner Amy' })).toBeVisible()
  await expect(table.getByRole('cell', { name: 'Learner Ben' })).toBeHidden()
})

test('shows a not-found state for an unknown worksheet', async ({ page }) => {
  await signUp(page.context(), 'Owner Kit')

  await page.goto('/submissions/does-not-exist')

  await expect(
    page.getByRole('heading', { name: 'Worksheet not found' }),
  ).toBeVisible()
})
