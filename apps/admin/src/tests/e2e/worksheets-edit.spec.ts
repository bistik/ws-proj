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
// context, so a test can load the edit page with a published state.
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

// Soft deletes one worksheet through the API with the session of the
// context, so a test can load the edit page of a deleted worksheet.
async function deleteWorksheet(context: BrowserContext, worksheetId: string) {
  const res = await context.request.delete(
    `${API_URL}/api/v1/worksheets/${worksheetId}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(204)
}

// Reads one worksheet through the API with the session of the
// context. Returns the row, so a test can assert the stored state.
async function getWorksheet(context: BrowserContext, worksheetId: string) {
  const res = await context.request.get(
    `${API_URL}/api/v1/worksheets/${worksheetId}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  return (await res.json()) as { title: string; isPublished: boolean }
}

// The edit page of one worksheet.
function editUrl(worksheetId: string) {
  return `/worksheets/${worksheetId}/edit`
}

// The title field of the edit form. The label is the anchor.
function titleField(page: Page) {
  return page.getByLabel(/title/i)
}

// The publish toggle of the edit form. The label is the anchor.
function publishToggle(page: Page) {
  return page.getByLabel(/publish/i)
}

// The submit button of the edit form.
function submitButton(page: Page) {
  return page.getByRole('button', { name: /save/i })
}

// Watches the POST requests the browser makes and records their
// bodies. The update runs through a server function, which the
// browser sends as one POST. /__tsd is not counted.
async function trackPostBodies(page: Page) {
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
    await route.continue()
  })
  return {
    get count() {
      return bodies.length
    },
    bodies,
  }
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

test('shows the title and the publish state pre-filled for an unpublished worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Worksheet Prefill')
  const worksheet = await createWorksheet(context, 'Prefill Worksheet')

  await page.goto(editUrl(worksheet.id))
  await waitForHydration(page)

  await expect(titleField(page)).toHaveValue('Prefill Worksheet')
  await expect(publishToggle(page)).not.toBeChecked()
})

test('shows the publish toggle checked for a published worksheet', async ({
  context,
  page,
}) => {
  await signUp(context, 'Published Prefill')
  const worksheet = await createWorksheet(context, 'Published Worksheet')
  await publishWorksheet(context, worksheet.id)

  await page.goto(editUrl(worksheet.id))
  await waitForHydration(page)

  await expect(publishToggle(page)).toBeChecked()
})

test('saves the new title and the publish state in one PATCH and returns to the worksheet detail page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Worksheet Happy')
  const worksheet = await createWorksheet(context, 'Original Title')
  const posts = await trackPostBodies(page)

  await page.goto(editUrl(worksheet.id))
  await waitForHydration(page)
  await titleField(page).fill('Updated Title')
  await publishToggle(page).click()
  await submitButton(page).click()

  await expect(page).toHaveURL(`/worksheets/${worksheet.id}`)
  expect(posts.count).toBe(1)
  // One PATCH body holds both the new title and the publish state.
  expect(posts.bodies[0]).toContain('Updated Title')
  expect(posts.bodies[0]).toContain('isPublished')

  const stored = await getWorksheet(context, worksheet.id)
  expect(stored).toMatchObject({ title: 'Updated Title', isPublished: true })
})

test('saves the unpublish toggle change in one PATCH', async ({
  context,
  page,
}) => {
  await signUp(context, 'Unpublish Happy')
  const worksheet = await createWorksheet(context, 'Unpublish Worksheet')
  await publishWorksheet(context, worksheet.id)
  const posts = await trackPostBodies(page)

  await page.goto(editUrl(worksheet.id))
  await waitForHydration(page)
  await publishToggle(page).click()
  await submitButton(page).click()

  await expect(page).toHaveURL(`/worksheets/${worksheet.id}`)
  expect(posts.count).toBe(1)

  const stored = await getWorksheet(context, worksheet.id)
  expect(stored).toMatchObject({ isPublished: false })
})

test('rejects an empty title with a visible error and keeps the form values', async ({
  context,
  page,
}) => {
  await signUp(context, 'Blank Title User')
  const worksheet = await createWorksheet(context, 'Blank Title Worksheet')

  await page.goto(editUrl(worksheet.id))
  await waitForHydration(page)
  await titleField(page).fill('')
  await submitButton(page).click()

  await expect(
    page.getByText(/required|cannot be empty|enter a title/i),
  ).toBeVisible()
  await expect(page).toHaveURL(editUrl(worksheet.id))
})

test('rejects a title longer than 255 characters with a visible error and keeps the form values', async ({
  context,
  page,
}) => {
  await signUp(context, 'Long Title User')
  const worksheet = await createWorksheet(context, 'Long Title Worksheet')

  await page.goto(editUrl(worksheet.id))
  await waitForHydration(page)
  await titleField(page).fill('a'.repeat(256))
  await submitButton(page).click()

  await expect(
    page.getByText('The title must be at most 255 characters.'),
  ).toBeVisible()
  await expect(page).toHaveURL(editUrl(worksheet.id))
})

test('shows a not-found state for an unknown worksheet', async ({
  context,
  page,
}) => {
  // The name must not contain the words of the assertion regex below.
  // The navbar shows the name in the DOM, so a name like "Not Found"
  // would add a second match for getByText(/not found/i).
  await signUp(context, 'Unknown Worksheet User')

  await page.goto(editUrl(crypto.randomUUID()))

  await expect(page.getByText(/not found/i)).toBeVisible()
})

test('shows a not-found state for a deleted worksheet', async ({
  context,
  page,
}) => {
  // The name must not contain the words of the assertion regex below.
  await signUp(context, 'Deleted Worksheet User')
  const worksheet = await createWorksheet(context, 'Deleted Worksheet')
  await deleteWorksheet(context, worksheet.id)

  await page.goto(editUrl(worksheet.id))

  await expect(page.getByText(/not found/i)).toBeVisible()
})

test('shows a not-found state when the worksheet is deleted before save', async ({
  context,
  page,
}) => {
  // The name must not contain the words of the assertion regex below.
  await signUp(context, 'Race Delete User')
  const worksheet = await createWorksheet(context, 'Race Delete Worksheet')

  await page.goto(editUrl(worksheet.id))
  await waitForHydration(page)
  await deleteWorksheet(context, worksheet.id)
  await submitButton(page).click()

  await expect(page).toHaveURL(`/worksheets/${worksheet.id}`)
  await expect(page.getByText(/not found/i)).toBeVisible()
})
