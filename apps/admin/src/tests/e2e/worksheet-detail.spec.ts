import { expect, test } from '@playwright/test'
import type { BrowserContext, Locator, Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { openActionsMenu, waitForHydration } from '../hydration'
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

// Creates one unit through the API with the session of the context.
// Returns the created row so a test can use the id.
async function createUnit(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/units`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; title: string }
}

// Creates one track through the API with the session of the context.
// Returns the created row so a test can use the id.
async function createTrack(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/tracks`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; title: string }
}

// Links one unit to one track through the API with the session of the
// context.
async function addTrackUnit(
  context: BrowserContext,
  trackId: string,
  unitId: string,
) {
  const res = await context.request.post(
    `${API_URL}/api/v1/tracks/${trackId}/units`,
    { headers: { Origin: ADMIN_URL }, data: { unitId } },
  )
  expect(res.status()).toBe(201)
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
        answerSlots: [{ slotIndex: 1 }],
      },
    },
  )
  expect(res.status()).toBe(201)
  const question = (await res.json()) as { id: string; position: number }
  return { ...question, prompt: promptText }
}

// Creates one multiple choice question through the API with the session
// of the context. Returns the created row so a test can use the id.
async function createChoiceQuestion(
  context: BrowserContext,
  worksheetId: string,
  promptText: string,
  options: { label: string; isCorrect: boolean }[],
) {
  const res = await context.request.post(
    `${API_URL}/api/v1/worksheets/${worksheetId}/questions`,
    {
      headers: { Origin: ADMIN_URL },
      data: {
        questionType: 'multiple_choice',
        promptText,
        promptImageUrl: 'https://example.com/prompt.png',
        options: options.map((option, index) => ({
          label: option.label,
          position: index + 1,
          isCorrect: option.isCorrect,
        })),
      },
    },
  )
  expect(res.status()).toBe(201)
  const question = (await res.json()) as { id: string; position: number }
  return { ...question, prompt: promptText }
}

// Creates one multi text question through the API with the session of
// the context. Returns the created row so a test can use the id.
async function createTextQuestion(
  context: BrowserContext,
  worksheetId: string,
  promptText: string,
  answerSlots: {
    slotLabel: string | null
    expectedAnswer: string | null
    answerFormat?: 'text' | 'number'
    fieldSize?: 'small' | 'medium' | 'large'
  }[],
) {
  const res = await context.request.post(
    `${API_URL}/api/v1/worksheets/${worksheetId}/questions`,
    {
      headers: { Origin: ADMIN_URL },
      data: {
        questionType: 'multi_text',
        promptText,
        answerSlots: answerSlots.map((slot, index) => ({
          slotIndex: index + 1,
          slotLabel: slot.slotLabel,
          expectedAnswer: slot.expectedAnswer,
          ...(slot.answerFormat ? { answerFormat: slot.answerFormat } : {}),
          ...(slot.fieldSize ? { fieldSize: slot.fieldSize } : {}),
        })),
      },
    },
  )
  expect(res.status()).toBe(201)
  const question = (await res.json()) as { id: string; position: number }
  return { ...question, prompt: promptText }
}

// One question owner view returned by the API.
type QuestionDetail = {
  id: string
  questionType: string
  promptText: string | null
  promptImageUrl: string | null
  options: {
    label: string
    position: number
    isCorrect?: boolean
  }[]
  answerSlots: {
    slotIndex: number
    slotLabel: string | null
    expectedAnswer?: string | null
    answerFormat: string
    fieldSize: string
  }[]
}

// Lists all questions of one worksheet through the API with the
// session of the context.
async function listWorksheetQuestions(
  context: BrowserContext,
  worksheetId: string,
) {
  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheetId}/questions`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const body = (await res.json()) as { questions: QuestionDetail[] }
  return body.questions
}

// Opens the Actions menu of one question row and selects the copy item.
async function clickCopyQuestion(page: Page, row: Locator) {
  await openActionsMenu(page, row)
  const copyItem = page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Copy question', exact: true })
  await expect(copyItem).toBeVisible()
  await waitForHydration(page, copyItem)
  await copyItem.click()
}

// The table row of one question on the detail page.
function questionRow(page: Page, prompt: string) {
  return page.getByRole('table').locator('tbody tr').filter({ hasText: prompt })
}

// Opens the Actions menu of one question row and selects a move item.
async function clickMoveQuestion(
  page: Page,
  row: Locator,
  label: 'Move up' | 'Move down',
) {
  await openActionsMenu(page, row)
  const item = page
    .getByRole('menu')
    .getByRole('menuitem', { name: label, exact: true })
  await expect(item).toBeVisible()
  await waitForHydration(page, item)
  await item.click()
}

const LAGOON_TEAL = 'rgb(50, 143, 151)'
const LAGOON_FOCUS = 'rgb(36, 111, 118)'

// Checks that every item of the open menu has the lagoon teal text
// color in the idle and focus states.
async function expectMenuItemsTeal(page: Page) {
  const menu = page.getByRole('menu')
  await expect(menu).toBeVisible()
  const items = menu.getByRole('menuitem')
  const count = await items.count()
  expect(count).toBeGreaterThan(0)
  const focusedIndex = await page.evaluate(() => {
    const active = document.activeElement
    const menuElement = document.querySelector('[role="menu"]')
    if (!(active instanceof HTMLElement) || !menuElement) return -1
    const item = active.closest('[role="menuitem"]')
    if (!item) return -1
    return Array.from(
      menuElement.querySelectorAll('[role="menuitem"]'),
    ).indexOf(item)
  })
  for (let index = 0; index < count; index++) {
    const item = items.nth(index)
    if (index === focusedIndex) {
      await expect(item).toHaveCSS('color', LAGOON_FOCUS)
    } else {
      await expect(item).toHaveCSS('color', LAGOON_TEAL)
    }
  }
  for (let index = 0; index < count; index++) {
    const item = items.nth(index)
    await item.focus()
    await expect(item).toHaveCSS('color', LAGOON_FOCUS)
  }
}

// The worksheet detail page of one worksheet.
function worksheetUrl(worksheetId: string) {
  return `/worksheets/${worksheetId}`
}

// The question view page of one question.
function questionUrl(worksheetId: string, questionId: string) {
  return `/worksheets/${worksheetId}/questions/${questionId}`
}

// The question edit page of one question.
function editUrl(worksheetId: string, questionId: string) {
  return `/worksheets/${worksheetId}/questions/${questionId}/edit`
}

// Publishes one worksheet through the API with the session of the
// context, so the detail page runs against a published state.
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
  ).toHaveCount(0)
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

test('shows an edit worksheet link above the questions table', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Edit Worksheet Link')
  const worksheet = await createWorksheet(context, 'Edit Worksheet Link')

  await page.goto(worksheetUrl(worksheet.id))

  const link = page.getByRole('link', { name: 'Edit worksheet' })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', `/worksheets/${worksheet.id}/edit`)
  const table = page.getByRole('table')
  await expect(table).toBeVisible()
  const linkBox = await link.boundingBox()
  if (linkBox === null) {
    throw new Error('the edit worksheet link has no bounding box')
  }
  const tableBox = await table.boundingBox()
  if (tableBox === null) {
    throw new Error('the questions table has no bounding box')
  }
  expect(linkBox.y + linkBox.height).toBeLessThan(tableBox.y)
})

test('shows the edit worksheet link for a published worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Edit Worksheet Published')
  const worksheet = await createWorksheet(context, 'Edit Worksheet Published')
  await publishWorksheet(context, worksheet.id)

  await page.goto(worksheetUrl(worksheet.id))

  const link = page.getByRole('link', { name: 'Edit worksheet' })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', `/worksheets/${worksheet.id}/edit`)
})

test('links each question row to the question view page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Row Link')
  const worksheet = await createWorksheet(context, 'Row Link Worksheet')
  const questions = [
    await createQuestion(context, worksheet.id, 1, 'Row Link Prompt One'),
    await createQuestion(context, worksheet.id, 2, 'Row Link Prompt Two'),
  ]

  await page.goto(worksheetUrl(worksheet.id))

  const table = page.getByRole('table')
  for (const question of questions) {
    const row = table.locator('tbody tr').filter({ hasText: question.prompt })
    const link = row.getByRole('link').first()
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute(
      'href',
      questionUrl(worksheet.id, question.id),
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

test('shows the action column header after type', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Action Header')
  const worksheet = await createWorksheet(context, 'Action Header Worksheet')
  await createQuestion(context, worksheet.id, 1, 'Action Header Prompt')

  await page.goto(worksheetUrl(worksheet.id))

  const table = page.getByRole('table')
  await expect(table.locator('thead th')).toHaveText([
    'Position',
    'Prompt',
    'Type',
    'Action',
  ])
})

test('links each question row to the question edit page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Edit Link')
  const worksheet = await createWorksheet(context, 'Edit Link Worksheet')
  const questions = [
    await createQuestion(context, worksheet.id, 1, 'Edit Link Prompt One'),
    await createQuestion(context, worksheet.id, 2, 'Edit Link Prompt Two'),
  ]

  await page.goto(worksheetUrl(worksheet.id))

  const table = page.getByRole('table')
  for (const question of questions) {
    const row = table.locator('tbody tr').filter({ hasText: question.prompt })
    await openActionsMenu(page, row)
    const menu = page.getByRole('menu')
    const link = menu.getByRole('menuitem', {
      name: 'Edit question',
      exact: true,
    })
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute(
      'href',
      editUrl(worksheet.id, question.id),
    )
    // Close the menu, so it does not overlap the next row.
    await row.getByRole('button', { name: 'Actions' }).click()
  }
})

test('shows the edit placeholder page for an edit link', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Edit Page')
  const worksheet = await createWorksheet(context, 'Edit Page Worksheet')
  const question = await createQuestion(
    context,
    worksheet.id,
    1,
    'Edit Page Prompt',
  )

  await page.goto(editUrl(worksheet.id, question.id))

  await expect(
    page.getByRole('heading', { name: 'Edit question' }),
  ).toBeVisible()
})

test('shows the question view page at the existing URL', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail View Route')
  const worksheet = await createWorksheet(context, 'View Route Worksheet')
  const question = await createQuestion(
    context,
    worksheet.id,
    1,
    'View Route Prompt',
  )

  await page.goto(questionUrl(worksheet.id, question.id))

  await expect(
    page.getByRole('heading', { name: 'View Route Prompt' }),
  ).toBeVisible()
})

test('spans the empty state row across all columns', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Empty Row')
  const worksheet = await createWorksheet(context, 'Empty Row Worksheet')

  await page.goto(worksheetUrl(worksheet.id))

  const cell = page.getByRole('table').locator('tbody td')
  await expect(cell).toHaveText('No questions yet.')
  await expect(cell).toHaveAttribute('colspan', '5')
})

test('shows a delete action in the actions menu of each question row', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Delete Action')
  const worksheet = await createWorksheet(context, 'Delete Action Worksheet')
  const questions = [
    await createQuestion(context, worksheet.id, 1, 'Delete Action Prompt One'),
    await createQuestion(context, worksheet.id, 2, 'Delete Action Prompt Two'),
  ]

  await page.goto(worksheetUrl(worksheet.id))

  const table = page.getByRole('table')
  for (const question of questions) {
    const row = table.locator('tbody tr').filter({ hasText: question.prompt })
    await openActionsMenu(page, row)
    const menu = page.getByRole('menu')
    await expect(menu).toBeVisible()
    await expect(
      menu.getByRole('menuitem', { name: 'Delete question', exact: true }),
    ).toBeVisible()
    await expect(
      menu.getByRole('menuitem', { name: 'Edit question', exact: true }),
    ).toBeVisible()
    // Close the menu, so it does not overlap the next row.
    await row.getByRole('button', { name: 'Actions' }).click()
  }
})

test('opens the confirm modal on delete and keeps the row after cancel', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Delete Cancel')
  const worksheet = await createWorksheet(context, 'Delete Cancel Worksheet')
  const question = await createQuestion(
    context,
    worksheet.id,
    1,
    'Delete Cancel Prompt',
  )

  await page.goto(worksheetUrl(worksheet.id))

  const table = page.getByRole('table')
  const row = table.locator('tbody tr').filter({ hasText: question.prompt })
  await openActionsMenu(page, row)
  const menu = page.getByRole('menu')
  const deleteItem = menu.getByRole('menuitem', {
    name: 'Delete question',
    exact: true,
  })
  await expect(deleteItem).toBeVisible()
  await waitForHydration(page, deleteItem)
  await deleteItem.click()

  // Clicking the delete item closes the menu and opens the modal.
  await expect(menu).toBeHidden()

  // The modal states the question title and offers a cancel and a
  // delete button. A plain text confirm prompt is not enough.
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Delete Cancel Prompt')
  await expect(dialog.getByRole('button', { name: /cancel/i })).toBeVisible()
  await expect(dialog.getByRole('button', { name: /delete/i })).toBeVisible()

  await dialog.getByRole('button', { name: /cancel/i }).click()

  await expect(dialog).toBeHidden()
  await expect(row).toBeVisible()
  await expect(table.locator('tbody tr')).toHaveCount(1)
})

test('removes the row and shows a toast after confirm', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Delete Confirm')
  const worksheet = await createWorksheet(context, 'Delete Confirm Worksheet')
  const question = await createQuestion(
    context,
    worksheet.id,
    1,
    'Delete Confirm Prompt',
  )

  await page.goto(worksheetUrl(worksheet.id))

  const table = page.getByRole('table')
  const row = table.locator('tbody tr').filter({ hasText: question.prompt })
  await openActionsMenu(page, row)
  const deleteItem = page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Delete question', exact: true })
  await expect(deleteItem).toBeVisible()
  await waitForHydration(page, deleteItem)
  await deleteItem.click()

  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: /delete/i }).click()

  await expect(page.getByText(/deleted/i)).toBeVisible()
  await expect(row).toHaveCount(0)
})

test('keeps the confirm dialog open while the delete request runs', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Delete Pending')
  const worksheet = await createWorksheet(context, 'Delete Pending Worksheet')
  const question = await createQuestion(
    context,
    worksheet.id,
    1,
    'Delete Pending Prompt',
  )

  // The delete runs through a server function, which the browser
  // sends as one POST. Hold that POST, so the test can check the
  // pending state before the call answers.
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/_serverFn/**', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue()
      return
    }
    await gate
    await route.continue()
  })

  await page.goto(worksheetUrl(worksheet.id))

  const row = page
    .getByRole('table')
    .locator('tbody tr')
    .filter({ hasText: question.prompt })
  await openActionsMenu(page, row)
  const deleteItem = page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Delete question', exact: true })
  await expect(deleteItem).toBeVisible()
  await waitForHydration(page, deleteItem)
  await deleteItem.click()

  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toBeVisible()
  const deleteButton = dialog.getByRole('button', { name: /delete/i })
  await waitForHydration(page, deleteButton)
  await deleteButton.click()

  // While the request runs, the dialog stays open and the button is
  // disabled, so a second confirm cannot hit an already deleted row.
  await expect(dialog).toBeVisible()
  await expect(deleteButton).toBeDisabled()

  release()

  await expect(dialog).toBeHidden()
  await expect(row).toHaveCount(0)
})

test('shows no delete action for a published worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Delete Published')
  const worksheet = await createWorksheet(context, 'Delete Published Worksheet')
  const question = await createQuestion(
    context,
    worksheet.id,
    1,
    'Delete Published Prompt',
  )

  // A draft shows the delete action, so the next assertion proves the
  // published state hides it, and not that the action never exists.
  await page.goto(worksheetUrl(worksheet.id))
  const row = page
    .getByRole('table')
    .locator('tbody tr')
    .filter({ hasText: question.prompt })
  await openActionsMenu(page, row)
  await expect(
    page
      .getByRole('menu')
      .getByRole('menuitem', { name: 'Delete question', exact: true }),
  ).toBeVisible()

  await publishWorksheet(context, worksheet.id)
  await page.goto(worksheetUrl(worksheet.id))

  await expect(row).toBeVisible()
  await openActionsMenu(page, row)
  const menu = page.getByRole('menu')
  await expect(menu).toBeVisible()
  await expect(
    menu.getByRole('menuitem', { name: 'Delete question', exact: true }),
  ).toHaveCount(0)
})

test('hides the edit action in the rows for a published worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Edit Published')
  const worksheet = await createWorksheet(context, 'Edit Published Worksheet')
  const questions = [
    await createQuestion(context, worksheet.id, 1, 'Edit Published Prompt One'),
    await createQuestion(context, worksheet.id, 2, 'Edit Published Prompt Two'),
  ]

  // A draft shows the edit action in every row, so the next
  // assertion proves the published state hides it, and not that
  // the action never exists.
  await page.goto(worksheetUrl(worksheet.id))
  const table = page.getByRole('table')
  for (const question of questions) {
    const row = table.locator('tbody tr').filter({ hasText: question.prompt })
    await openActionsMenu(page, row)
    const menu = page.getByRole('menu')
    const link = menu.getByRole('menuitem', {
      name: 'Edit question',
      exact: true,
    })
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute(
      'href',
      editUrl(worksheet.id, question.id),
    )
    // Close the menu, so it does not overlap the next row.
    await row.getByRole('button', { name: 'Actions' }).click()
  }

  await publishWorksheet(context, worksheet.id)
  await page.goto(worksheetUrl(worksheet.id))

  for (const question of questions) {
    const row = table.locator('tbody tr').filter({ hasText: question.prompt })
    await expect(row).toBeVisible()
    await openActionsMenu(page, row)
    const menu = page.getByRole('menu')
    await expect(menu).toBeVisible()
    await expect(
      menu.getByRole('menuitem', { name: 'Edit question', exact: true }),
    ).toHaveCount(0)
    // Close the menu, so it does not overlap the next row.
    await row.getByRole('button', { name: 'Actions' }).click()
  }
})

test('hides the add question link for a published worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Add Published')
  const worksheet = await createWorksheet(context, 'Add Published Worksheet')

  // A draft shows the link, so the next assertion proves the
  // published state hides it, and not that the link never exists.
  await page.goto(worksheetUrl(worksheet.id))
  const addLink = page.getByRole('link', { name: 'Add question' })
  await expect(addLink).toBeVisible()
  await expect(addLink).toHaveAttribute(
    'href',
    `/worksheets/${worksheet.id}/questions/new`,
  )

  await publishWorksheet(context, worksheet.id)
  await page.goto(worksheetUrl(worksheet.id))

  await expect(page.getByRole('link', { name: 'Add question' })).toHaveCount(0)
})

test('shows the track, unit, and worksheet breadcrumb above the heading', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Unit Breadcrumb')
  const track = await createTrack(context, 'Crumb Track')
  const unit = await createUnit(context, 'Crumb Unit')
  await addTrackUnit(context, track.id, unit.id)
  const worksheet = await createWorksheet(context, 'Crumb Worksheet')
  // Link the worksheet to the unit through the API, because the
  // create form has no unit field yet.
  const res = await context.request.patch(
    `${API_URL}/api/v1/worksheets/${worksheet.id}`,
    { headers: { Origin: ADMIN_URL }, data: { unitId: unit.id } },
  )
  expect(res.status()).toBe(200)

  await page.goto(worksheetUrl(worksheet.id))

  // The navbar has no label, so the navigation role matches only the
  // breadcrumb of this page.
  const nav = page.getByRole('navigation', { name: 'Breadcrumb' })
  await expect(nav).toBeVisible()
  await expect(nav).toHaveText(
    /Crumb Track[\s\S]*Crumb Unit[\s\S]*Crumb Worksheet/,
  )
  const links = nav.getByRole('link')
  await expect(links).toHaveCount(2)
  await expect(links.nth(0)).toHaveText('Crumb Track')
  await expect(links.nth(0)).toHaveAttribute('href', `/tracks/${track.id}`)
  await expect(links.nth(1)).toHaveText('Crumb Unit')
  await expect(links.nth(1)).toHaveAttribute('href', `/units/${unit.id}`)
  await expect(nav.getByRole('link', { name: 'Crumb Worksheet' })).toHaveCount(
    0,
  )
  await expect(nav.getByText('Crumb Worksheet')).toBeVisible()
})

test('shows a no-unit breadcrumb without links for a worksheet without a unit', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail No Unit')
  const worksheet = await createWorksheet(context, 'No Unit Worksheet')

  await page.goto(worksheetUrl(worksheet.id))

  await expect(
    page.getByRole('heading', { name: 'No Unit Worksheet' }),
  ).toBeVisible()
  const nav = page.getByRole('navigation', { name: 'Breadcrumb' })
  await expect(nav).toBeVisible()
  await expect(nav).toHaveText(
    /\(No Unit assigned to\)[\s\S]*No Unit Worksheet/,
  )
  await expect(nav.getByRole('link')).toHaveCount(0)
})

test('shows a copy question action in the actions menu of each question row', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Copy Action')
  const worksheet = await createWorksheet(context, 'Copy Action Worksheet')
  const questions = [
    await createQuestion(context, worksheet.id, 1, 'Copy Action Prompt One'),
    await createQuestion(context, worksheet.id, 2, 'Copy Action Prompt Two'),
  ]

  await page.goto(worksheetUrl(worksheet.id))

  const table = page.getByRole('table')
  for (const [index, question] of questions.entries()) {
    const row = table.locator('tbody tr').filter({ hasText: question.prompt })
    await openActionsMenu(page, row)
    const menu = page.getByRole('menu')
    await expect(menu).toBeVisible()
    await expect(
      menu.getByRole('menuitem', { name: 'Copy question', exact: true }),
    ).toBeVisible()
    // The copy item follows the edit and move items and precedes remix.
    const items = menu.getByRole('menuitem')
    const expected =
      index === 0
        ? [
            'Edit question',
            'Move down',
            'Copy question',
            'Remix question…',
            'Delete question',
          ]
        : [
            'Edit question',
            'Move up',
            'Copy question',
            'Remix question…',
            'Delete question',
          ]
    await expect(items).toHaveText(expected)
    // Close the menu, so it does not overlap the next row.
    await row.getByRole('button', { name: 'Actions' }).click()
  }
})

test('creates a copy at the end of the worksheet with the prefixed prompt', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Copy Row')
  const worksheet = await createWorksheet(context, 'Copy Row Worksheet')
  await createQuestion(context, worksheet.id, 1, 'Copy Source Prompt One')
  await createQuestion(context, worksheet.id, 2, 'Copy Source Prompt Two')

  await page.goto(worksheetUrl(worksheet.id))

  const table = page.getByRole('table')
  const sourceRow = table
    .locator('tbody tr')
    .filter({ hasText: 'Copy Source Prompt One' })
  await clickCopyQuestion(page, sourceRow)

  // The copy runs without a confirm modal, shows a toast, and reloads
  // the list so the new row appears at the end.
  await expect(table.locator('tbody tr')).toHaveCount(3)
  await expect(table.locator('tbody tr').nth(2)).toContainText(
    'Copy of Copy Source Prompt One',
  )
  await expect(toasterList(page).getByText('Question copied')).toBeVisible()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
})

test('keeps the options and correct marks in a copy of a choice question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Copy Choice')
  const worksheet = await createWorksheet(context, 'Copy Choice Worksheet')
  const source = await createChoiceQuestion(
    context,
    worksheet.id,
    'Copy Choice Prompt',
    [
      { label: 'Option A', isCorrect: true },
      { label: 'Option B', isCorrect: false },
      { label: 'Option C', isCorrect: true },
    ],
  )

  await page.goto(worksheetUrl(worksheet.id))

  const table = page.getByRole('table')
  const row = table
    .locator('tbody tr')
    .filter({ hasText: 'Copy Choice Prompt' })
  await clickCopyQuestion(page, row)

  await expect(
    table.locator('tbody tr').filter({ hasText: 'Copy of Copy Choice Prompt' }),
  ).toBeVisible()

  const questions = await listWorksheetQuestions(context, worksheet.id)
  const copy = questions.find(
    (question) => question.promptText === 'Copy of Copy Choice Prompt',
  )
  if (!copy) {
    throw new Error('the question list has no copy of the choice question')
  }
  expect(copy.id).not.toBe(source.id)
  expect(copy.questionType).toBe('multiple_choice')
  expect(copy).not.toHaveProperty('points')
  expect(copy.promptImageUrl).toBe('https://example.com/prompt.png')
  expect(
    copy.options.map((option) => ({
      label: option.label,
      position: option.position,
      isCorrect: option.isCorrect,
    })),
  ).toEqual([
    { label: 'Option A', position: 1, isCorrect: true },
    { label: 'Option B', position: 2, isCorrect: false },
    { label: 'Option C', position: 3, isCorrect: true },
  ])
})

test('keeps the answer slots, expected answers, answer format, and field size in a copy of a text question', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Copy Text')
  const worksheet = await createWorksheet(context, 'Copy Text Worksheet')
  const source = await createTextQuestion(
    context,
    worksheet.id,
    'Copy Text Prompt',
    [
      {
        slotLabel: 'First',
        expectedAnswer: '4',
        answerFormat: 'number',
        fieldSize: 'large',
      },
      { slotLabel: null, expectedAnswer: null, fieldSize: 'small' },
    ],
  )

  await page.goto(worksheetUrl(worksheet.id))

  const table = page.getByRole('table')
  const row = table.locator('tbody tr').filter({ hasText: 'Copy Text Prompt' })
  await clickCopyQuestion(page, row)

  await expect(
    table.locator('tbody tr').filter({ hasText: 'Copy of Copy Text Prompt' }),
  ).toBeVisible()

  const questions = await listWorksheetQuestions(context, worksheet.id)
  const copy = questions.find(
    (question) => question.promptText === 'Copy of Copy Text Prompt',
  )
  if (!copy) {
    throw new Error('the question list has no copy of the text question')
  }
  expect(copy.id).not.toBe(source.id)
  expect(copy.questionType).toBe('multi_text')
  expect(copy).not.toHaveProperty('points')
  expect(
    copy.answerSlots.map((slot) => ({
      slotIndex: slot.slotIndex,
      slotLabel: slot.slotLabel,
      expectedAnswer: slot.expectedAnswer,
      answerFormat: slot.answerFormat,
      fieldSize: slot.fieldSize,
    })),
  ).toEqual([
    {
      slotIndex: 1,
      slotLabel: 'First',
      expectedAnswer: '4',
      answerFormat: 'number',
      fieldSize: 'large',
    },
    {
      slotIndex: 2,
      slotLabel: null,
      expectedAnswer: null,
      answerFormat: 'text',
      fieldSize: 'small',
    },
  ])
})

test('shows no copy question action for a published worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Copy Published')
  const worksheet = await createWorksheet(context, 'Copy Published Worksheet')
  const questions = [
    await createQuestion(context, worksheet.id, 1, 'Copy Published Prompt One'),
    await createQuestion(context, worksheet.id, 2, 'Copy Published Prompt Two'),
  ]

  // A draft shows the copy action in every row, so the next assertion
  // proves the published state hides it, and not that the action never
  // exists.
  await page.goto(worksheetUrl(worksheet.id))
  const table = page.getByRole('table')
  for (const question of questions) {
    const row = table.locator('tbody tr').filter({ hasText: question.prompt })
    await openActionsMenu(page, row)
    const menu = page.getByRole('menu')
    await expect(
      menu.getByRole('menuitem', { name: 'Copy question', exact: true }),
    ).toBeVisible()
    // Close the menu, so it does not overlap the next row.
    await row.getByRole('button', { name: 'Actions' }).click()
  }

  await publishWorksheet(context, worksheet.id)
  await page.goto(worksheetUrl(worksheet.id))

  for (const question of questions) {
    const row = table.locator('tbody tr').filter({ hasText: question.prompt })
    await expect(row).toBeVisible()
    await openActionsMenu(page, row)
    const menu = page.getByRole('menu')
    await expect(menu).toBeVisible()
    await expect(
      menu.getByRole('menuitem', { name: 'Copy question', exact: true }),
    ).toHaveCount(0)
    // Close the menu, so it does not overlap the next row.
    await row.getByRole('button', { name: 'Actions' }).click()
  }
})

test('shows the API error toast and keeps the table unchanged when the copy fails', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Copy Failure')
  const worksheet = await createWorksheet(context, 'Copy Failure Worksheet')
  await createQuestion(context, worksheet.id, 1, 'Copy Failure Prompt')

  await page.goto(worksheetUrl(worksheet.id))
  const table = page.getByRole('table')
  const row = table
    .locator('tbody tr')
    .filter({ hasText: 'Copy Failure Prompt' })

  // Publish the worksheet after the page loads. The stale menu item
  // still shows, and the API rejects the copy with 400.
  await publishWorksheet(context, worksheet.id)
  await clickCopyQuestion(page, row)

  await expect(
    toasterList(page).getByText(/published and its questions cannot change/i),
  ).toBeVisible()
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await expect(row).toBeVisible()
})

test('shows Move down without Move up in the first question row menu', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Move First Row')
  const worksheet = await createWorksheet(context, 'Move First Row Worksheet')
  await createQuestion(context, worksheet.id, 1, 'Move First Prompt One')
  await createQuestion(context, worksheet.id, 2, 'Move First Prompt Two')

  await page.goto(worksheetUrl(worksheet.id))
  const row = questionRow(page, 'Move First Prompt One')
  await openActionsMenu(page, row)
  const menu = page.getByRole('menu')
  await expect(
    menu.getByRole('menuitem', { name: 'Move down', exact: true }),
  ).toBeVisible()
  await expect(
    menu.getByRole('menuitem', { name: 'Move up', exact: true }),
  ).toHaveCount(0)
})

test('shows Move up without Move down in the last question row menu', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Move Last Row')
  const worksheet = await createWorksheet(context, 'Move Last Row Worksheet')
  await createQuestion(context, worksheet.id, 1, 'Move Last Prompt One')
  await createQuestion(context, worksheet.id, 2, 'Move Last Prompt Two')

  await page.goto(worksheetUrl(worksheet.id))
  const row = questionRow(page, 'Move Last Prompt Two')
  await openActionsMenu(page, row)
  const menu = page.getByRole('menu')
  await expect(
    menu.getByRole('menuitem', { name: 'Move up', exact: true }),
  ).toBeVisible()
  await expect(
    menu.getByRole('menuitem', { name: 'Move down', exact: true }),
  ).toHaveCount(0)
})

test('shows both move actions in a middle question row menu', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Move Middle Row')
  const worksheet = await createWorksheet(context, 'Move Middle Row Worksheet')
  await createQuestion(context, worksheet.id, 1, 'Move Middle Prompt One')
  await createQuestion(context, worksheet.id, 2, 'Move Middle Prompt Two')
  await createQuestion(context, worksheet.id, 3, 'Move Middle Prompt Three')

  await page.goto(worksheetUrl(worksheet.id))
  const row = questionRow(page, 'Move Middle Prompt Two')
  await openActionsMenu(page, row)
  const menu = page.getByRole('menu')
  await expect(
    menu.getByRole('menuitem', { name: 'Move up', exact: true }),
  ).toBeVisible()
  await expect(
    menu.getByRole('menuitem', { name: 'Move down', exact: true }),
  ).toBeVisible()
})

test('hides both move actions on a single-question worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Move Single Question')
  const worksheet = await createWorksheet(context, 'Move Single Worksheet')
  await createQuestion(context, worksheet.id, 1, 'Move Single Prompt One')
  const second = await createQuestion(
    context,
    worksheet.id,
    2,
    'Move Single Prompt Two',
  )

  // Two questions show the move actions, so the last step proves the
  // single-question state hides both.
  await page.goto(worksheetUrl(worksheet.id))
  const firstRow = questionRow(page, 'Move Single Prompt One')
  await openActionsMenu(page, firstRow)
  const firstMenu = page.getByRole('menu')
  await expect(
    firstMenu.getByRole('menuitem', { name: 'Move down', exact: true }),
  ).toBeVisible()
  await firstRow.getByRole('button', { name: 'Actions' }).click()
  const secondRow = questionRow(page, 'Move Single Prompt Two')
  await openActionsMenu(page, secondRow)
  const secondMenu = page.getByRole('menu')
  await expect(
    secondMenu.getByRole('menuitem', { name: 'Move up', exact: true }),
  ).toBeVisible()
  await secondRow.getByRole('button', { name: 'Actions' }).click()

  const res = await context.request.delete(
    `${API_URL}/api/v1/worksheets/${worksheet.id}/questions/${second.id}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(204)

  await page.goto(worksheetUrl(worksheet.id))
  const row = questionRow(page, 'Move Single Prompt One')
  await openActionsMenu(page, row)
  const menu = page.getByRole('menu')
  await expect(
    menu.getByRole('menuitem', { name: 'Move up', exact: true }),
  ).toHaveCount(0)
  await expect(
    menu.getByRole('menuitem', { name: 'Move down', exact: true }),
  ).toHaveCount(0)
})

test('hides both move actions for a published worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Move Published')
  const worksheet = await createWorksheet(context, 'Move Published Worksheet')
  const prompts = [
    'Move Published Prompt One',
    'Move Published Prompt Two',
    'Move Published Prompt Three',
  ]
  await createQuestion(context, worksheet.id, 1, prompts[0])
  await createQuestion(context, worksheet.id, 2, prompts[1])
  await createQuestion(context, worksheet.id, 3, prompts[2])

  // A draft shows both move actions on the middle row, so the next
  // assertion proves the published state hides them.
  await page.goto(worksheetUrl(worksheet.id))
  const middleRow = questionRow(page, prompts[1])
  await openActionsMenu(page, middleRow)
  const draftMenu = page.getByRole('menu')
  await expect(
    draftMenu.getByRole('menuitem', { name: 'Move up', exact: true }),
  ).toBeVisible()
  await expect(
    draftMenu.getByRole('menuitem', { name: 'Move down', exact: true }),
  ).toBeVisible()
  await middleRow.getByRole('button', { name: 'Actions' }).click()

  await publishWorksheet(context, worksheet.id)
  await page.goto(worksheetUrl(worksheet.id))

  for (const prompt of prompts) {
    const row = questionRow(page, prompt)
    await expect(row).toBeVisible()
    await openActionsMenu(page, row)
    const menu = page.getByRole('menu')
    await expect(
      menu.getByRole('menuitem', { name: 'Move up', exact: true }),
    ).toHaveCount(0)
    await expect(
      menu.getByRole('menuitem', { name: 'Move down', exact: true }),
    ).toHaveCount(0)
    // Close the menu, so it does not overlap the next row.
    await row.getByRole('button', { name: 'Actions' }).click()
  }
})

test('moves a question up and updates the table order and positions', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Move Up')
  const worksheet = await createWorksheet(context, 'Move Up Worksheet')
  await createQuestion(context, worksheet.id, 1, 'Move Up Prompt One')
  await createQuestion(context, worksheet.id, 2, 'Move Up Prompt Two')

  await page.goto(worksheetUrl(worksheet.id))
  const table = page.getByRole('table')
  const row = questionRow(page, 'Move Up Prompt Two')
  await clickMoveQuestion(page, row, 'Move up')

  await expect(toasterList(page).getByText('Question moved up')).toBeVisible()
  const rows = table.locator('tbody tr')
  await expect(rows.nth(0)).toContainText('Move Up Prompt Two')
  await expect(rows.nth(0).locator('td').nth(0)).toHaveText('1')
  await expect(rows.nth(1)).toContainText('Move Up Prompt One')
  await expect(rows.nth(1).locator('td').nth(0)).toHaveText('2')
})

test('moves a question down and updates the table order and positions', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Move Down')
  const worksheet = await createWorksheet(context, 'Move Down Worksheet')
  await createQuestion(context, worksheet.id, 1, 'Move Down Prompt One')
  await createQuestion(context, worksheet.id, 2, 'Move Down Prompt Two')

  await page.goto(worksheetUrl(worksheet.id))
  const table = page.getByRole('table')
  const row = questionRow(page, 'Move Down Prompt One')
  await clickMoveQuestion(page, row, 'Move down')

  await expect(toasterList(page).getByText('Question moved down')).toBeVisible()
  const rows = table.locator('tbody tr')
  await expect(rows.nth(0)).toContainText('Move Down Prompt Two')
  await expect(rows.nth(0).locator('td').nth(0)).toHaveText('1')
  await expect(rows.nth(1)).toContainText('Move Down Prompt One')
  await expect(rows.nth(1).locator('td').nth(0)).toHaveText('2')
})

test('shows the API error toast and keeps the table order when a move fails', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Move API Failure')
  const worksheet = await createWorksheet(context, 'Move API Failure Worksheet')
  await createQuestion(context, worksheet.id, 1, 'Move Failure Prompt One')
  await createQuestion(context, worksheet.id, 2, 'Move Failure Prompt Two')

  await page.goto(worksheetUrl(worksheet.id))
  const table = page.getByRole('table')

  // Publish the worksheet after the page loads. The stale menu item
  // still shows, and the API rejects the move with 400.
  await publishWorksheet(context, worksheet.id)
  const row = questionRow(page, 'Move Failure Prompt Two')
  await clickMoveQuestion(page, row, 'Move up')

  await expect(
    toasterList(page).getByText(/published and its questions cannot change/i),
  ).toBeVisible()
  const rows = table.locator('tbody tr')
  await expect(rows.nth(0)).toContainText('Move Failure Prompt One')
  await expect(rows.nth(0).locator('td').nth(0)).toHaveText('1')
  await expect(rows.nth(1)).toContainText('Move Failure Prompt Two')
  await expect(rows.nth(1).locator('td').nth(0)).toHaveText('2')
})

test('shows the retry toast and keeps the table order when a move cannot send', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Move Offline')
  const worksheet = await createWorksheet(context, 'Move Offline Worksheet')
  await createQuestion(context, worksheet.id, 1, 'Move Offline Prompt One')
  await createQuestion(context, worksheet.id, 2, 'Move Offline Prompt Two')

  await page.goto(worksheetUrl(worksheet.id))
  const table = page.getByRole('table')
  await page.route('**/_serverFn/**', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue()
      return
    }
    await route.abort('connectionfailed')
  })

  const row = questionRow(page, 'Move Offline Prompt Two')
  await clickMoveQuestion(page, row, 'Move up')

  await expect(
    toasterList(page).getByText('Move question failed. Try again.'),
  ).toBeVisible()
  const rows = table.locator('tbody tr')
  await expect(rows.nth(0)).toContainText('Move Offline Prompt One')
  await expect(rows.nth(0).locator('td').nth(0)).toHaveText('1')
  await expect(rows.nth(1)).toContainText('Move Offline Prompt Two')
  await expect(rows.nth(1).locator('td').nth(0)).toHaveText('2')
})

test('disables the move item while the move request is in flight', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Move Pending')
  const worksheet = await createWorksheet(context, 'Move Pending Worksheet')
  await createQuestion(context, worksheet.id, 1, 'Move Pending Prompt One')
  await createQuestion(context, worksheet.id, 2, 'Move Pending Prompt Two')
  await createQuestion(context, worksheet.id, 3, 'Move Pending Prompt Three')

  await page.goto(worksheetUrl(worksheet.id))

  // Hold the server function POST, so the test can check the pending
  // state before the request answers.
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/_serverFn/**', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue()
      return
    }
    await gate
    await route.continue()
  })

  const row = questionRow(page, 'Move Pending Prompt Two')
  await clickMoveQuestion(page, row, 'Move up')

  const menu = page.getByRole('menu')
  if (!(await menu.isVisible())) {
    await openActionsMenu(page, row)
  }
  const moveUp = menu.getByRole('menuitem', { name: 'Move up', exact: true })
  const moveDown = menu.getByRole('menuitem', {
    name: 'Move down',
    exact: true,
  })
  await expect(moveUp).toBeVisible()
  await expect(moveUp).toBeDisabled()
  await expect(moveDown).toBeVisible()
  await expect(moveDown).toBeDisabled()

  release()

  await expect(toasterList(page).getByText('Question moved up')).toBeVisible()
  const rows = page.getByRole('table').locator('tbody tr')
  await expect(rows.nth(0)).toContainText('Move Pending Prompt Two')
})

test('colors every action menu item lagoon teal, including focus state', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Menu Color')
  const worksheet = await createWorksheet(context, 'Menu Color Worksheet')
  await createQuestion(context, worksheet.id, 1, 'Menu Color Prompt One')
  await createQuestion(context, worksheet.id, 2, 'Menu Color Prompt Two')
  await createUnit(context, 'Menu Color Unit')
  await createTrack(context, 'Menu Color Track')

  await page.goto(worksheetUrl(worksheet.id))
  await openActionsMenu(page, questionRow(page, 'Menu Color Prompt One'))
  await expectMenuItemsTeal(page)
  await page.keyboard.press('Escape')

  await page.goto('/worksheets')
  await openActionsMenu(
    page,
    page
      .getByRole('table')
      .locator('tbody tr')
      .filter({ hasText: 'Menu Color Worksheet' }),
  )
  await expectMenuItemsTeal(page)
  await page.keyboard.press('Escape')

  await page.goto('/units')
  await openActionsMenu(
    page,
    page
      .getByRole('table')
      .locator('tbody tr')
      .filter({ hasText: 'Menu Color Unit' }),
  )
  await expectMenuItemsTeal(page)
  await page.keyboard.press('Escape')

  await page.goto('/tracks')
  await openActionsMenu(
    page,
    page
      .getByRole('table')
      .locator('tbody tr')
      .filter({ hasText: 'Menu Color Track' }),
  )
  await expectMenuItemsTeal(page)
})

// Opens the Actions menu of one question row and selects the remix item.
async function clickRemixQuestion(page: Page, row: Locator) {
  await openActionsMenu(page, row)
  const remixItem = page
    .getByRole('menu')
    .getByRole('menuitem', { name: /remix question/i })
  await expect(remixItem).toBeVisible()
  await waitForHydration(page, remixItem)
  await remixItem.click()
}

// The submit button of the remix dialog.
function remixSubmitButton(dialog: Locator) {
  return dialog.getByRole('button', { name: /remix/i })
}

test('opens the remix dialog and sends the selected parameters', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Remix Dialog')
  const worksheet = await createWorksheet(context, 'Remix Dialog Worksheet')
  const question = await createQuestion(
    context,
    worksheet.id,
    1,
    'Remix Dialog Prompt',
  )

  await page.goto(worksheetUrl(worksheet.id))

  await clickRemixQuestion(page, questionRow(page, question.prompt))

  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByLabel(/difficulty/i).selectOption('harder')
  await dialog.getByLabel(/change/i).selectOption('values')
  await dialog.getByLabel(/instruction/i).fill('Use larger numbers.')

  // Record the server function request instead of calling the LLM.
  const bodies: string[] = []
  await page.route('**/_serverFn/**', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue()
      return
    }
    bodies.push(route.request().postData() ?? '')
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        result: { status: 'error', message: 'stop' },
      }),
    })
  })

  await waitForHydration(page, remixSubmitButton(dialog))
  await remixSubmitButton(dialog).click()

  await expect.poll(() => bodies.length).toBeGreaterThan(0)
  expect(bodies[0]).toContain('harder')
  expect(bodies[0]).toContain('values')
  expect(bodies[0]).toContain('Use larger numbers.')
  expect(bodies[0]).toContain(question.id)
})

test('creates the remixed question and reloads the list', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Remix Success')
  const worksheet = await createWorksheet(context, 'Remix Success Worksheet')
  const question = await createQuestion(
    context,
    worksheet.id,
    1,
    'Remix Success Prompt',
  )

  await page.goto(worksheetUrl(worksheet.id))
  const table = page.getByRole('table')
  await expect(table.locator('tbody tr')).toHaveCount(1)

  // Create the row through the API, so the table reload must fetch it.
  const remixed = await createQuestion(
    context,
    worksheet.id,
    2,
    'Remixed Success Prompt',
  )
  await page.route('**/_serverFn/**', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue()
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        result: {
          status: 'ok',
          question: {
            id: remixed.id,
            worksheetId: worksheet.id,
            questionType: 'short_text',
            position: remixed.position,
            promptText: 'Remixed Success Prompt',
          },
        },
      }),
    })
  })

  await clickRemixQuestion(page, questionRow(page, question.prompt))
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await waitForHydration(page, remixSubmitButton(dialog))
  await remixSubmitButton(dialog).click()

  await expect(
    toasterList(page).getByText('Question remixed'),
  ).toBeVisible()
  await expect(table.locator('tbody tr')).toHaveCount(2)
  await expect(
    table.locator('tbody tr').filter({ hasText: 'Remixed Success Prompt' }),
  ).toBeVisible()
})

test('shows the API error toast and keeps the table unchanged when a remix fails', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Remix Failure')
  const worksheet = await createWorksheet(context, 'Remix Failure Worksheet')
  const question = await createQuestion(
    context,
    worksheet.id,
    1,
    'Remix Failure Prompt',
  )

  await page.goto(worksheetUrl(worksheet.id))
  const table = page.getByRole('table')
  const row = questionRow(page, question.prompt)

  // Publish the worksheet after the page loads. The stale action still
  // shows, and the API rejects the remix with 400.
  await publishWorksheet(context, worksheet.id)
  await clickRemixQuestion(page, row)
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await waitForHydration(page, remixSubmitButton(dialog))
  await remixSubmitButton(dialog).click()

  await expect(
    toasterList(page).getByText(/published and its questions cannot change/i),
  ).toBeVisible()
  // The dialog stays open so the user can retry.
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await expect(row).toBeVisible()
})

test('hides the remix question action for a published worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Remix Published')
  const worksheet = await createWorksheet(context, 'Remix Published Worksheet')
  const question = await createQuestion(
    context,
    worksheet.id,
    1,
    'Remix Published Prompt',
  )

  // A draft shows the remix action, so the next assertion proves the
  // published state hides it.
  await page.goto(worksheetUrl(worksheet.id))
  const row = questionRow(page, question.prompt)
  await openActionsMenu(page, row)
  await expect(
    page
      .getByRole('menu')
      .getByRole('menuitem', { name: /remix question/i }),
  ).toBeVisible()
  await row.getByRole('button', { name: 'Actions' }).click()

  await publishWorksheet(context, worksheet.id)
  await page.goto(worksheetUrl(worksheet.id))

  await expect(row).toBeVisible()
  await openActionsMenu(page, row)
  await expect(
    page
      .getByRole('menu')
      .getByRole('menuitem', { name: /remix question/i }),
  ).toHaveCount(0)
})
