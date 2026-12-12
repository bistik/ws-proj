import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { openActionsMenu, waitForHydration } from '../hydration'
import { toasterList } from '../toaster'
import { ADMIN_URL, API_URL } from '../urls'

// Creates one unit through the API with the session of the
// context. Returns the created row so a test can use the id.
async function createUnit(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/units`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; title: string }
}

// Soft deletes one unit through the API with the session of the
// context, so a confirm in the UI answers 404 and the toast shows
// the API message.
async function deleteUnit(context: BrowserContext, unitId: string) {
  const res = await context.request.delete(`${API_URL}/api/v1/units/${unitId}`, {
    headers: { Origin: ADMIN_URL },
  })
  expect(res.status()).toBe(204)
}

// The edit page of one unit.
function editUrl(unitId: string) {
  return `/units/${unitId}/edit`
}

// The table row of one unit on the list page.
function unitRow(page: Page, title: string) {
  return page.getByRole('table').locator('tbody tr').filter({ hasText: title })
}

// The title field of the edit form. The label is the anchor.
function titleField(page: Page) {
  return page.getByLabel(/title/i)
}

// The submit button of the edit form.
function submitButton(page: Page) {
  return page.getByRole('button', { name: /save|update|submit/i })
}

// Waits until the edit form is visible and React controls it. The
// visible check runs first, so a missing edit page fails with a
// clear locator message before the hydration probe.
async function waitForEditForm(page: Page) {
  const form = page.locator('form')
  await expect(form).toBeVisible()
  await waitForHydration(page, form)
}

// Counts the POST requests the browser makes. The update runs
// through a server function, which the browser sends as one POST.
// The devtools pipe /__tsd is not traffic, so it is not counted.
async function countPosts(page: Page) {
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
    await route.continue()
  })
  return {
    get count() {
      return count
    },
  }
}

test('shows an actions menu with Edit unit and Delete unit in each unit row', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Menu Items')
  await createUnit(context, 'Menu Unit One')
  await createUnit(context, 'Menu Unit Two')

  await page.goto('/units')

  for (const title of ['Menu Unit One', 'Menu Unit Two']) {
    const row = unitRow(page, title)
    await openActionsMenu(page, row)
    const menu = page.getByRole('menu')
    await expect(
      menu.getByRole('menuitem', { name: 'Edit unit', exact: true }),
    ).toBeVisible()
    await expect(
      menu.getByRole('menuitem', { name: 'Delete unit', exact: true }),
    ).toBeVisible()
    // Close the menu, so it does not overlap the next row.
    await row.getByRole('button', { name: 'Actions' }).click()
  }
})

test('opens the edit form with the current title prefilled from the Edit unit item', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Edit Open')
  const unit = await createUnit(context, 'Prefill Unit')

  await page.goto('/units')

  const row = unitRow(page, 'Prefill Unit')
  await openActionsMenu(page, row)
  const editItem = page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Edit unit', exact: true })
  await waitForHydration(page, editItem)
  await editItem.click()

  await expect(page).toHaveURL(editUrl(unit.id))
  await expect(titleField(page)).toHaveValue('Prefill Unit')
})

test('updates the title, shows a toast, and returns to the units list', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Update Happy')
  const unit = await createUnit(context, 'Original Unit Title')

  await page.goto(editUrl(unit.id))
  await waitForEditForm(page)
  await titleField(page).fill('Updated Unit Title')
  await submitButton(page).click()

  await expect(toasterList(page).getByText(/saved|updated/i)).toBeVisible()
  await expect(page).toHaveURL(/\/units$/)
  await expect(
    page.getByRole('cell', { name: 'Updated Unit Title' }),
  ).toBeVisible()
  await expect(
    page.getByRole('cell', { name: 'Original Unit Title' }),
  ).toHaveCount(0)
})

test('rejects an empty title without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Edit Empty')
  const unit = await createUnit(context, 'Empty Edit Unit')
  const posts = await countPosts(page)

  await page.goto(editUrl(unit.id))
  await waitForEditForm(page)
  await titleField(page).fill('')
  await submitButton(page).click()

  await expect(
    page.getByText(/required|cannot be empty|enter a title/i),
  ).toBeVisible()
  // Validation blocks the submit, so the button stays enabled and
  // no request goes out.
  await expect(submitButton(page)).toBeEnabled()
  expect(posts.count).toBe(0)
  await expect(page).toHaveURL(editUrl(unit.id))
})

test('opens the confirm modal on Delete unit and keeps the row after cancel', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Delete Cancel')
  await createUnit(context, 'Cancel Unit')

  await page.goto('/units')

  const table = page.getByRole('table')
  const row = unitRow(page, 'Cancel Unit')
  await openActionsMenu(page, row)
  const deleteItem = page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Delete unit', exact: true })
  await expect(deleteItem).toBeVisible()
  await waitForHydration(page, deleteItem)
  await deleteItem.click()

  // Clicking the delete item closes the menu and opens the modal.
  await expect(page.getByRole('menu')).toBeHidden()

  // The modal states the unit title and offers a cancel and a
  // delete button.
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Cancel Unit')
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
  await signUp(context, 'Unit Delete Confirm')
  await createUnit(context, 'Confirm Delete Unit')

  await page.goto('/units')

  const row = unitRow(page, 'Confirm Delete Unit')
  await openActionsMenu(page, row)
  const deleteItem = page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Delete unit', exact: true })
  await expect(deleteItem).toBeVisible()
  await waitForHydration(page, deleteItem)
  await deleteItem.click()

  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: /delete/i }).click()

  await expect(toasterList(page).getByText(/deleted/i)).toBeVisible()
  await expect(row).toHaveCount(0)
})

test('keeps the row and shows an error toast when the delete request fails', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unit Delete Fail')
  const unit = await createUnit(context, 'Failed Delete Unit')

  await page.goto('/units')

  // The row is in the DOM already. The API delete makes the confirm
  // answer 404, so the toast shows the API message.
  const row = unitRow(page, 'Failed Delete Unit')
  await deleteUnit(context, unit.id)
  await openActionsMenu(page, row)
  const deleteItem = page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Delete unit', exact: true })
  await expect(deleteItem).toBeVisible()
  await waitForHydration(page, deleteItem)
  await deleteItem.click()

  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: /delete/i }).click()

  await expect(
    toasterList(page).getByText(/not found|failed|error|try again/i),
  ).toBeVisible()
  await expect(row).toBeVisible()
})
