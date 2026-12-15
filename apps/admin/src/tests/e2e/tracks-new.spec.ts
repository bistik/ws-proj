import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { toasterList } from '../toaster'

// The title field of the create form. The label is the anchor, like
// the units form.
function titleField(page: Page) {
  return page.getByLabel(/title/i)
}

// The submit button of the create form.
function submitButton(page: Page) {
  return page.getByRole('button', { name: 'Create track' })
}

// Watches the POST requests the browser makes, with an optional delay
// per request. The track POST can go out from the browser directly or
// through a server function, so the handler matches any URL.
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
  await expect(page.locator('form')).toBeVisible()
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
  await signUp(context, 'Track New Empty')
  const posts = await trackPosts(page)

  await page.goto('/tracks/new')
  await waitForHydration(page)
  await submitButton(page).click()

  await expect(page.getByText('Enter a title.')).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('rejects a whitespace-only title without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track New Blank')
  const posts = await trackPosts(page)

  await page.goto('/tracks/new')
  await waitForHydration(page)
  await titleField(page).fill('   ')
  await submitButton(page).click()

  await expect(page.getByText('Enter a title.')).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('rejects a title longer than 200 characters without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track New Long')
  const posts = await trackPosts(page)

  await page.goto('/tracks/new')
  await waitForHydration(page)
  await titleField(page).fill('a'.repeat(201))
  await submitButton(page).click()

  await expect(
    page.getByText('The title must be at most 200 characters.'),
  ).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('creates a track, confirms with a toast, and returns to the index', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track New Happy')

  await page.goto('/tracks/new')
  await waitForHydration(page)
  await titleField(page).fill('E2E Created Track')
  await submitButton(page).click()

  // The toast confirms the create. The index text also matches the
  // toast wording, so the text locator is scoped to the toaster list.
  await expect(toasterList(page).getByText('Track created')).toBeVisible()
  await expect(page).toHaveURL(/\/tracks$/)
  await expect(
    page.getByRole('cell', { name: 'E2E Created Track' }),
  ).toBeVisible()
})

test('disables the submit button and sends only one request during a double submit', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track New Double')
  const posts = await trackPosts(page, 750)

  await page.goto('/tracks/new')
  await waitForHydration(page)
  const button = submitButton(page)
  await titleField(page).fill('E2E Double Track')

  // Two clicks in the same tick, before React re-renders with
  // disabled. The isSubmitting guard, not the state, blocks the second.
  await button.evaluate((el) => {
    const target = el as HTMLButtonElement
    target.click()
    target.click()
  })

  await expect(button).toBeDisabled()
  await expect(page.getByTestId('create-track-spinner')).toBeVisible()
  await expect(page).toHaveURL(/\/tracks$/)
  expect(posts.count).toBe(1)
})

test('shows an error and keeps the form values when the request fails', async ({
  context,
  page,
}) => {
  await signUp(context, 'Track New Offline')
  await abortPosts(page)

  await page.goto('/tracks/new')
  await waitForHydration(page)
  await titleField(page).fill('E2E Offline Track')
  await submitButton(page).click()

  await expect(
    toasterList(page).getByText('Create track failed. Try again.'),
  ).toBeVisible()
  await expect(titleField(page)).toHaveValue('E2E Offline Track')
  await expect(page).toHaveURL(/\/tracks\/new$/)
})
