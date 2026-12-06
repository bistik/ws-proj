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

test('lists the submissions to the worksheets of the user in a table', async ({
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

  await page.goto('/submissions')

  const table = page.getByRole('table')
  await expect(table).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /worksheet/i }),
  ).toBeVisible()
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
  await expect(rowA.getByRole('cell', { name: 'History Quiz' })).toBeVisible()
  await expect(rowA.getByText(/in.?progress/i)).toBeVisible()

  const rowB = page.getByRole('row', { name: /Learner Ben/ })
  await expect(rowB).toBeVisible()
  await expect(rowB.getByText(/graded/i)).toBeVisible()
})

test('shows the submitted date of a graded submission', async ({
  browser,
  page,
}) => {
  await signUp(page.context(), 'Owner Eli')
  const worksheet = await createWorksheet(page.context(), 'Science Quiz')

  const learner = await browser.newContext()
  await signUp(learner, 'Learner Fay')
  const submission = await startSubmission(learner, worksheet.id)
  await submitSubmission(learner, worksheet.id, submission.id)

  await page.goto('/submissions')

  // The submitted date is a plain ISO prefix, like the created date
  // of the worksheets table. It matches the UTC date of today.
  const today = new Date().toISOString().slice(0, 10)
  const row = page.getByRole('row', { name: /Learner Fay/ })
  await expect(row).toBeVisible()
  await expect(row.getByText(today)).toBeVisible()
})

test('shows only the submissions to the worksheets of the signed-in user', async ({
  browser,
  page,
}) => {
  // The second owner lives in a separate context, so the two
  // sessions never share cookies.
  const otherOwner = await browser.newContext()
  await signUp(otherOwner, 'Owner Gus')
  const foreignWorksheet = await createWorksheet(otherOwner, 'Foreign Worksheet')
  const foreignLearner = await browser.newContext()
  await signUp(foreignLearner, 'Learner Hal')
  await startSubmission(foreignLearner, foreignWorksheet.id)
  await foreignLearner.close()
  await otherOwner.close()

  await signUp(page.context(), 'Owner Ivy')
  const ownWorksheet = await createWorksheet(page.context(), 'Owned Worksheet')
  const ownLearner = await browser.newContext()
  await signUp(ownLearner, 'Learner Jo')
  await startSubmission(ownLearner, ownWorksheet.id)

  await page.goto('/submissions')

  const table = page.getByRole('table')
  await expect(
    table.getByRole('cell', { name: 'Owned Worksheet' }),
  ).toBeVisible()
  await expect(
    table.getByRole('cell', { name: 'Foreign Worksheet' }),
  ).toBeHidden()
})

test('hides a submission made by the user to a foreign worksheet', async ({
  browser,
  page,
}) => {
  const otherOwner = await browser.newContext()
  await signUp(otherOwner, 'Owner Kit')
  const foreignWorksheet = await createWorksheet(otherOwner, 'Foreign Worksheet')

  await signUp(page.context(), 'Owner Lee')
  // The owner acts as a learner on the foreign worksheet. This is a
  // submission made by the user, not one to the worksheets of the user.
  await startSubmission(page.context(), foreignWorksheet.id)

  await page.goto('/submissions')

  const table = page.getByRole('table')
  await expect(table).toBeVisible()
  await expect(
    table.getByRole('cell', { name: 'Foreign Worksheet' }),
  ).toBeHidden()
})
