import { expect, test as base } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

import { signUp } from '../sign-up'
import { ADMIN_URL, API_URL } from '../urls'

// Local D1 files of the isolated E2E API server.
const D1_DIR = fileURLToPath(
  new URL(
    '../../../../api/.wrangler/e2e-state/v3/d1/miniflare-D1DatabaseObject',
    import.meta.url,
  ),
)

// Noon UTC on a fixed day, so the date does not depend on the time zone.
const BASE_TIME = Date.UTC(2026, 0, 15, 12, 0, 0) / 1000

// The table headers in the order of the issue.
const COLUMNS = [
  'Created',
  'User',
  'Kind',
  'Status',
  'Model',
  'Duration',
  'Input tokens',
  'Output tokens',
  'Worksheet',
  'Source question',
  'Result question',
]

// Opens the local D1 file that has the llm_call table.
function openDb() {
  for (const name of readdirSync(D1_DIR)) {
    if (!name.endsWith('.sqlite')) continue
    const db = new DatabaseSync(join(D1_DIR, name))
    db.exec('PRAGMA busy_timeout = 10000')
    const table = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'llm_call'",
      )
      .get()
    if (table) return db
    db.close()
  }
  throw new Error('the local D1 database has no llm_call table')
}

// Empty llm_call before each test, so the global list has only test rows.
const test = base.extend<{ _resetLlmCalls: void }>({
  _resetLlmCalls: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const db = openDb()
      db.exec('DELETE FROM llm_call')
      db.close()
      await use()
    },
    { auto: true },
  ],
})

// Creates one worksheet and two questions through the API.
async function createSeedIds(context: BrowserContext) {
  const worksheetRes = await context.request.post(
    `${API_URL}/api/v1/worksheets`,
    {
      headers: { Origin: ADMIN_URL },
      data: { title: 'LLM calls worksheet' },
    },
  )
  expect(worksheetRes.status()).toBe(201)
  const worksheet = (await worksheetRes.json()) as {
    id: string
    userId: string
  }
  const createQuestion = async (position: number) => {
    const res = await context.request.post(
      `${API_URL}/api/v1/worksheets/${worksheet.id}/questions`,
      {
        headers: { Origin: ADMIN_URL },
        data: {
          position,
          questionType: 'short_text',
          promptText: 'LLM calls question',
          answerSlots: [{ slotIndex: 1 }],
        },
      },
    )
    expect(res.status()).toBe(201)
    return ((await res.json()) as { id: string }).id
  }
  const sourceQuestionId = await createQuestion(1)
  const resultQuestionId = await createQuestion(2)
  return {
    userId: worksheet.userId,
    worksheetId: worksheet.id,
    sourceQuestionId,
    resultQuestionId,
  }
}

type SeedIds = Awaited<ReturnType<typeof createSeedIds>>

type LlmCallSeed = {
  createdAt: number
  kind?: string
  status?: string
  model?: string
  durationMs?: number | null
  inputTokens?: number | null
  outputTokens?: number | null
  resultQuestionId?: string | null
}

// Inserts audit rows directly into local D1, because no API creates
// controlled rows.
function insertLlmCalls(ids: SeedIds, rows: LlmCallSeed[]) {
  const db = openDb()
  try {
    const statement = db.prepare(
      'INSERT INTO llm_call ' +
        '(id, user_id, kind, worksheet_id, source_question_id, ' +
        'result_question_id, model, status, input_tokens, output_tokens, ' +
        'duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    for (const row of rows) {
      statement.run(
        `llm-call-${crypto.randomUUID()}`,
        ids.userId,
        row.kind ?? 'remix',
        ids.worksheetId,
        ids.sourceQuestionId,
        row.resultQuestionId === undefined
          ? ids.resultQuestionId
          : row.resultQuestionId,
        row.model ?? 'test-model',
        row.status ?? 'success',
        row.inputTokens === undefined ? 120 : row.inputTokens,
        row.outputTokens === undefined ? 80 : row.outputTokens,
        row.durationMs === undefined ? 950 : row.durationMs,
        row.createdAt,
      )
    }
  } finally {
    db.close()
  }
}

// The data rows of the LLM calls table, without the header row.
function tableRows(page: Page) {
  return page.getByRole('table').locator('tbody tr')
}

test('redirects /llm-calls to /login without a session', async ({ page }) => {
  await page.goto('/llm-calls')

  await expect(page).toHaveURL(/\/login\?redirect=%2Fllm-calls$/)
  await expect(page.getByRole('button', { name: /^sign in$/i })).toBeVisible()
})

test('shows rows newest first with the expected columns', async ({
  context,
  page,
}) => {
  await signUp(context, 'LLM List Admin', 'admin')
  const ids = await createSeedIds(context)
  insertLlmCalls(ids, [
    {
      createdAt: BASE_TIME,
      kind: 'older-kind',
      status: 'failed',
      model: 'older-model',
      durationMs: 10,
      inputTokens: 1,
      outputTokens: 2,
    },
    {
      createdAt: BASE_TIME + 60,
      kind: 'newer-kind',
      status: 'success',
      model: 'newer-model',
      durationMs: 950,
      inputTokens: 120,
      outputTokens: 80,
    },
  ])

  await page.goto('/llm-calls')

  await expect(
    page.getByRole('heading', { name: 'LLM Calls (2)' }),
  ).toBeVisible()
  await expect(page.getByRole('columnheader')).toHaveText(COLUMNS)
  const rows = tableRows(page)
  await expect(rows).toHaveCount(2)

  const newer = rows.nth(0)
  await expect(newer.getByRole('cell').nth(0)).toContainText(/\d{1,2}:\d{2}/)
  await expect(newer.getByRole('cell').nth(1)).toHaveText(ids.userId)
  await expect(newer.getByRole('cell').nth(2)).toHaveText('newer-kind')
  await expect(newer.getByRole('cell').nth(3)).toHaveText('success')
  await expect(newer.getByRole('cell').nth(4)).toHaveText('newer-model')
  await expect(newer.getByRole('cell').nth(5)).toHaveText('950')
  await expect(newer.getByRole('cell').nth(6)).toHaveText('120')
  await expect(newer.getByRole('cell').nth(7)).toHaveText('80')
  await expect(newer.getByRole('cell').nth(8)).toHaveText(ids.worksheetId)
  await expect(newer.getByRole('cell').nth(9)).toHaveText(ids.sourceQuestionId)
  await expect(newer.getByRole('cell').nth(10)).toHaveText(ids.resultQuestionId)

  await expect(rows.nth(1).getByRole('cell').nth(4)).toHaveText('older-model')
})

test('shows a dash for nullable fields', async ({ context, page }) => {
  await signUp(context, 'LLM Nullable Admin', 'admin')
  const ids = await createSeedIds(context)
  insertLlmCalls(ids, [
    {
      createdAt: BASE_TIME,
      resultQuestionId: null,
      durationMs: null,
      inputTokens: null,
      outputTokens: null,
    },
  ])

  await page.goto('/llm-calls')

  const row = tableRows(page).nth(0)
  await expect(row.getByRole('cell').nth(5)).toHaveText('—')
  await expect(row.getByRole('cell').nth(6)).toHaveText('—')
  await expect(row.getByRole('cell').nth(7)).toHaveText('—')
  await expect(row.getByRole('cell').nth(10)).toHaveText('—')
})

test('changes the page and URL with Next and Previous', async ({
  context,
  page,
}) => {
  await signUp(context, 'LLM Paged Admin', 'admin')
  const ids = await createSeedIds(context)
  insertLlmCalls(
    ids,
    Array.from({ length: 21 }, (_, index) => ({
      createdAt: BASE_TIME + index,
      model: `paged-model-${index}`,
    })),
  )

  await page.goto('/llm-calls')

  await expect(
    page.getByRole('heading', { name: 'LLM Calls (21)' }),
  ).toBeVisible()
  const rows = tableRows(page)
  await expect(rows).toHaveCount(20)
  await expect(page.getByText('Page 1 of 2')).toBeVisible()
  const previous = page.getByRole('button', { name: 'Previous' })
  const next = page.getByRole('button', { name: 'Next' })
  await expect(previous).toBeDisabled()
  await expect(next).toBeEnabled()

  await next.click()

  await expect(page).toHaveURL(/\/llm-calls\?page=2$/)
  await expect(rows).toHaveCount(1)
  await expect(rows.nth(0)).toContainText('paged-model-0')
  await expect(page.getByText('Page 2 of 2')).toBeVisible()
  await expect(previous).toBeEnabled()
  await expect(next).toBeDisabled()

  await previous.click()

  await expect(page).toHaveURL(/\/llm-calls$/)
  await expect(rows).toHaveCount(20)
  await expect(page.getByText('Page 1 of 2')).toBeVisible()
})

test('redirects a page past the last page to the last page', async ({
  context,
  page,
}) => {
  await signUp(context, 'LLM Redirect Admin', 'admin')
  const ids = await createSeedIds(context)
  insertLlmCalls(
    ids,
    Array.from({ length: 21 }, (_, index) => ({
      createdAt: BASE_TIME + index,
      model: `paged-model-${index}`,
    })),
  )

  await page.goto('/llm-calls?page=3')

  await expect(page).toHaveURL(/\/llm-calls\?page=2$/)
  const rows = tableRows(page)
  await expect(rows).toHaveCount(1)
  await expect(rows.nth(0)).toContainText('paged-model-0')
  await expect(page.getByText('Page 2 of 2')).toBeVisible()
})

test('shows the empty message when there are no calls', async ({
  context,
  page,
}) => {
  await signUp(context, 'LLM Empty Admin', 'admin')

  await page.goto('/llm-calls')

  await expect(page.getByText(/no llm calls yet/i)).toBeVisible()
})

test('shows no row actions and no detail page links', async ({
  context,
  page,
}) => {
  await signUp(context, 'LLM Read Only Admin', 'admin')
  const ids = await createSeedIds(context)
  insertLlmCalls(ids, [{ createdAt: BASE_TIME }])

  await page.goto('/llm-calls')

  const table = page.getByRole('table')
  await expect(tableRows(page)).toHaveCount(1)
  await expect(table.getByRole('button')).toHaveCount(0)
  await expect(table.getByRole('link')).toHaveCount(0)
  await expect(page.locator('a[href*="/llm-calls/"]')).toHaveCount(0)
})
