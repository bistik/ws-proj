import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { toasterList } from '../toaster'

// The title field of the create form. The label is the anchor, like
// the sign-in form fields.
function titleField(page: Page) {
  return page.getByLabel(/title/i)
}

// The submit button of the create form. The name is free within these
// three verbs.
function submitButton(page: Page) {
  return page.getByRole('button', { name: /create|save|submit/i })
}

// Watches the POST requests the browser makes, with an optional delay
// per request. The worksheet POST can go out from the browser directly
// or through a server function, so the handler matches any URL.
async function trackPosts(page: Page, delayMs = 0) {
  let count = 0
  await page.route('**/*', async (route) => {
    if (route.request().method() !== 'POST') {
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

test('rejects an empty title without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'New Empty')
  const posts = await trackPosts(page)

  await page.goto('/worksheets/new')
  await waitForHydration(page)
  await submitButton(page).click()

  await expect(
    page.getByText(/required|cannot be empty|enter a title/i),
  ).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('rejects a title longer than 255 characters without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'New Long')
  const posts = await trackPosts(page)

  await page.goto('/worksheets/new')
  await waitForHydration(page)
  await titleField(page).fill('a'.repeat(256))
  await submitButton(page).click()

  await expect(page.getByText(/255|too long|at most/i)).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('rejects a whitespace-only title without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'New Blank')
  const posts = await trackPosts(page)

  await page.goto('/worksheets/new')
  await waitForHydration(page)
  await titleField(page).fill('   ')
  await submitButton(page).click()

  await expect(
    page.getByText(/required|cannot be empty|enter a title/i),
  ).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('creates a worksheet, confirms with a toast, and returns to the index', async ({
  context,
  page,
}) => {
  await signUp(context, 'New Happy')

  await page.goto('/worksheets/new')
  await waitForHydration(page)
  await titleField(page).fill('E2E Created Worksheet')
  await submitButton(page).click()

  // The toast confirms the create. The index text also matches the
  // toast wording, so the text locator is scoped to the toaster list.
  await expect(toasterList(page).getByText(/worksheet.*created/i)).toBeVisible()
  await expect(page).toHaveURL(/\/worksheets$/)
  await expect(
    page.getByRole('cell', { name: 'E2E Created Worksheet' }),
  ).toBeVisible()
})

test('disables the submit button and sends only one request during a double submit', async ({
  context,
  page,
}) => {
  await signUp(context, 'New Double')
  const posts = await trackPosts(page, 750)

  await page.goto('/worksheets/new')
  await waitForHydration(page)
  const button = submitButton(page)
  await titleField(page).fill('E2E Double Worksheet')

  // Two clicks in the same tick, before React re-renders with
  // disabled. The isSubmitting guard, not the state, blocks the second.
  await button.evaluate((el) => {
    const target = el as HTMLButtonElement
    target.click()
    target.click()
  })

  await expect(button).toBeDisabled()
  await expect(page.getByTestId('create-worksheet-spinner')).toBeVisible()
  await expect(page).toHaveURL(/\/worksheets$/)
  expect(posts.count).toBe(1)
})

test('shows an error and keeps the form values when the request fails', async ({
  context,
  page,
}) => {
  await signUp(context, 'New Offline')
  await abortPosts(page)

  await page.goto('/worksheets/new')
  await waitForHydration(page)
  await titleField(page).fill('E2E Offline Worksheet')
  await submitButton(page).click()

  await expect(
    page.getByText(/failed|error|unavailable|try again/i),
  ).toBeVisible()
  await expect(titleField(page)).toHaveValue('E2E Offline Worksheet')
  await expect(page).toHaveURL(/\/worksheets\/new$/)
})
