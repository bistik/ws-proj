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

// Creates one short text question through the API. Returns the row so
// a test can read the answer slot id.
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
        promptText: 'E2E submissions question',
        answerSlots: [{ slotIndex: 1, expectedAnswer: 'E2E answer' }],
      },
    },
  )
  expect(res.status()).toBe(201)
  return (await res.json()) as {
    id: string
    answerSlots: Array<{ id: string }>
  }
}

// Answers the only question of the worksheet. The answer completes the
// submission, so the header ends with the status graded.
async function answerSubmission(
  context: BrowserContext,
  worksheetId: string,
  question: { id: string; answerSlots: Array<{ id: string }> },
) {
  const res = await context.request.post(
    `${API_URL}/api/v1/worksheets/${worksheetId}/questions/${question.id}/answer`,
    {
      headers: { Origin: ADMIN_URL },
      data: {
        answers: [
          { slotId: question.answerSlots[0].id, answerText: 'E2E answer' },
        ],
      },
    },
  )
  expect(res.status()).toBe(201)
}

test('lists the worksheets of the user and links each title to its submissions page', async ({
  page,
}) => {
  await signUp(page.context(), 'Owner Dana')
  const history = await createWorksheet(page.context(), 'History Quiz')
  const science = await createWorksheet(page.context(), 'Science Quiz')
  // The index lists only worksheets with submissions, so start one
  // for each worksheet.
  await startSubmission(page.context(), history.id)
  await startSubmission(page.context(), science.id)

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
  await expect(page).toHaveURL(
    new RegExp(`/worksheets/${history.id}/submissions$`),
  )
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
  const question = await createQuestion(page.context(), worksheet.id, 1)

  const learnerA = await browser.newContext()
  await signUp(learnerA, 'Learner Amy')
  await startSubmission(learnerA, worksheet.id)

  const learnerB = await browser.newContext()
  await signUp(learnerB, 'Learner Ben')
  await startSubmission(learnerB, worksheet.id)
  await answerSubmission(learnerB, worksheet.id, question)

  await page.goto(`/worksheets/${worksheet.id}/submissions`)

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

  await page.goto(`/worksheets/${worksheetA.id}/submissions`)

  const table = page.getByRole('table')
  await expect(table.getByRole('cell', { name: 'Learner Amy' })).toBeVisible()
  await expect(table.getByRole('cell', { name: 'Learner Ben' })).toBeHidden()
})

test('shows a not-found state for an unknown worksheet', async ({ page }) => {
  await signUp(page.context(), 'Owner Kit')

  await page.goto('/worksheets/does-not-exist/submissions')

  await expect(
    page.getByRole('heading', { name: 'Worksheet not found' }),
  ).toBeVisible()
})

test('redirects the old submissions path to the worksheet submissions page', async ({
  page,
}) => {
  await signUp(page.context(), 'Owner Dana')
  const worksheet = await createWorksheet(page.context(), 'History Quiz')
  await startSubmission(page.context(), worksheet.id)

  await page.goto(`/submissions/${worksheet.id}`)

  await expect(page).toHaveURL(
    new RegExp(`/worksheets/${worksheet.id}/submissions$`),
  )
  await expect(
    page.getByRole('heading', { name: 'History Quiz' }),
  ).toBeVisible()
})

test('hides a worksheet without submissions on the index', async ({ page }) => {
  await signUp(page.context(), 'Owner Dana')
  await createWorksheet(page.context(), 'Empty Quiz')
  const worksheet = await createWorksheet(page.context(), 'History Quiz')
  await startSubmission(page.context(), worksheet.id)

  await page.goto('/submissions')

  const table = page.getByRole('table')
  await expect(table.getByRole('cell', { name: 'History Quiz' })).toBeVisible()
  await expect(table.getByRole('cell', { name: 'Empty Quiz' })).toBeHidden()
})

test('orders the worksheets by their latest submission, newest first', async ({
  page,
}) => {
  await signUp(page.context(), 'Owner Dana')
  const older = await createWorksheet(page.context(), 'Older Quiz')
  await startSubmission(page.context(), older.id)
  // created_at has second precision. Poll the list until the first
  // submission is one second old, so the second submission gets a
  // different timestamp without a fixed delay.
  await expect
    .poll(
      async () => {
        const res = await page.context().request.get(
          `${API_URL}/api/v1/worksheets?limit=100`,
          { headers: { Origin: ADMIN_URL } },
        )
        const body = (await res.json()) as {
          worksheets: Array<{
            id: string
            latestSubmissionAt: string | null
          }>
        }
        const olderRow = body.worksheets.find(
          (worksheet) => worksheet.id === older.id,
        )
        const latestSubmissionAt = olderRow?.latestSubmissionAt
        return (
          typeof latestSubmissionAt === 'string' &&
          Date.parse(latestSubmissionAt) + 1000 < Date.now()
        )
      },
      { timeout: 15_000 },
    )
    .toBe(true)
  // Created last, so the current creation-date order puts this
  // worksheet first. The feature must sort it first by submission
  // date instead.
  const newer = await createWorksheet(page.context(), 'Newer Quiz')
  await startSubmission(page.context(), newer.id)

  await page.goto('/submissions')

  // One header row plus the two worksheets with submissions.
  const rows = page.getByRole('table').getByRole('row')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(1)).toContainText('Newer Quiz')
  await expect(rows.nth(2)).toContainText('Older Quiz')
})

test('shows the submissions count column before the created column', async ({
  page,
}) => {
  await signUp(page.context(), 'Owner Dana')
  const worksheet = await createWorksheet(page.context(), 'History Quiz')
  await startSubmission(page.context(), worksheet.id)

  await page.goto('/submissions')

  const table = page.getByRole('table')
  await expect(table.getByRole('columnheader')).toHaveText([
    'Title',
    'Submissions',
    'Created',
  ])
  const row = table.getByRole('row', { name: /History Quiz/ })
  await expect(row.getByRole('cell', { name: '1', exact: true })).toBeVisible()
})

test('paginates the table with 20 rows per page', async ({ page }) => {
  await signUp(page.context(), 'Owner Paige')
  for (let i = 1; i <= 21; i++) {
    const worksheet = await createWorksheet(page.context(), `Paged Quiz ${i}`)
    await startSubmission(page.context(), worksheet.id)
  }

  await page.goto('/submissions')

  // The heading shows the full count, not the page size.
  const heading = page.getByRole('heading', { name: 'Submissions (21)' })
  await expect(heading).toBeVisible()
  // One header row plus 20 data rows.
  const rows = page.getByRole('table').getByRole('row')
  await expect(rows).toHaveCount(21)

  const previous = page.getByRole('button', { name: 'Previous' })
  const next = page.getByRole('button', { name: 'Next' })
  await expect(previous).toBeDisabled()
  await next.click()

  await expect(page).toHaveURL(/page=2/)
  await expect(heading).toBeVisible()
  // One header row plus the remaining data row.
  await expect(rows).toHaveCount(2)
  await expect(next).toBeDisabled()
})

test('redirects a page beyond the last page to the last page', async ({
  page,
}) => {
  await signUp(page.context(), 'Owner Paige')
  for (let i = 1; i <= 21; i++) {
    const worksheet = await createWorksheet(page.context(), `Paged Quiz ${i}`)
    await startSubmission(page.context(), worksheet.id)
  }

  await page.goto('/submissions?page=3')

  await expect(page).toHaveURL(/page=2/)
  // One header row plus the remaining data row.
  const rows = page.getByRole('table').getByRole('row')
  await expect(rows).toHaveCount(2)
})

test('redirects a page beyond the last page when no submissions exist', async ({
  page,
}) => {
  await signUp(page.context(), 'Owner Kit')

  await page.goto('/submissions?page=5')

  // The default page stays out of the URL.
  await expect(page).toHaveURL(/\/submissions$/)
  await expect(page.getByText('No submissions yet.')).toBeVisible()
})

test('shows the empty state text and no pagination without submissions', async ({
  page,
}) => {
  await signUp(page.context(), 'Owner Kit')

  await page.goto('/submissions')

  await expect(page.getByText('No submissions yet.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Previous' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Next' })).toHaveCount(0)
})
