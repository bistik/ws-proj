import { expect, test } from '@playwright/test'
import type { BrowserContext } from '@playwright/test'

import { signUp } from '../sign-up'
import { openActionsMenu, waitForHydration } from '../hydration'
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
        points: 1,
        answerSlots: [{ slotIndex: 1 }],
      },
    },
  )
  expect(res.status()).toBe(201)
  const question = (await res.json()) as { id: string; position: number }
  return { ...question, prompt: promptText }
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
  ).toBeVisible()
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

test('shows the action column header after points', async ({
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
    'Points',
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

test('shows the unit breadcrumb above the heading', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail Unit Breadcrumb')
  const unit = await createUnit(context, 'Crumb Unit')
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
  const link = nav.getByRole('link', { name: 'Crumb Unit' })
  await expect(link).toHaveAttribute('href', `/units/${unit.id}`)
  await expect(nav.getByText('Crumb Worksheet')).toBeVisible()
})

test('shows no breadcrumb for a worksheet without a unit', async ({
  context,
  page,
}) => {
  await signUp(context, 'Detail No Unit')
  const worksheet = await createWorksheet(context, 'No Unit Worksheet')

  await page.goto(worksheetUrl(worksheet.id))

  await expect(
    page.getByRole('heading', { name: 'No Unit Worksheet' }),
  ).toBeVisible()
  await expect(
    page.getByRole('navigation', { name: 'Breadcrumb' }),
  ).toHaveCount(0)
})
