import { expect, test } from '@playwright/test'
import type { Browser, BrowserContext, Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { toasterList } from '../toaster'
import { ADMIN_URL, API_URL } from '../urls'

type UserOption = { id: string; name: string; email: string }

// Creates one track through the API with the session of the context.
async function createTrack(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/tracks`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; title: string }
}

// Soft deletes one track through the API with the session of the context.
async function deleteTrack(context: BrowserContext, trackId: string) {
  const res = await context.request.delete(
    `${API_URL}/api/v1/tracks/${trackId}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(204)
}

// Signs up a separate user and returns its id, name, and email.
async function createUser(browser: Browser, name: string) {
  const other = await browser.newContext()
  const email = await signUp(other, name, 'admin')
  const res = await other.request.get(
    `${API_URL}/api/v1/users?search=${encodeURIComponent(email)}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const data = (await res.json()) as { users: UserOption[] }
  const user = data.users.find((row) => row.email === email)
  await other.close()
  if (user === undefined) {
    throw new Error(`the created user ${email} is not in the user list`)
  }
  return user
}

// Assigns one user to one track through the API.
async function createAssignment(
  context: BrowserContext,
  trackId: string,
  userId: string,
) {
  const res = await context.request.post(
    `${API_URL}/api/v1/tracks/${trackId}/assignments`,
    {
      headers: { Origin: ADMIN_URL },
      data: { userId },
    },
  )
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string }
}

// The assignments page of one track.
function assignmentsUrl(trackId: string) {
  return `/tracks/${trackId}/assignments`
}

// The add assignment form of one track.
function newAssignmentUrl(trackId: string) {
  return `/tracks/${trackId}/assignments/new`
}

// The user select of the add assignment form.
function userSelect(page: Page) {
  return page.getByRole('combobox', { name: /user/i })
}

// The submit button of the add assignment form.
function submitButton(page: Page) {
  return page.getByRole('button', { name: 'Assign user' })
}

// The table row of one assignment on the assignments page.
function assignmentRow(page: Page, text: string) {
  return page.getByRole('table').locator('tbody tr').filter({ hasText: text })
}

// React attaches its props to the form only after hydration. Before
// that, a select never reaches the form state.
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

// Selects one user after the option from the API is rendered.
async function selectUser(page: Page, user: UserOption) {
  const select = userSelect(page)
  await expect(select.locator('option', { hasText: user.email })).toHaveCount(1)
  await select.selectOption(user.id)
}

// Watches POST requests with an optional delay and records each body.
// The devtools pipe /__tsd is not traffic.
async function trackPosts(page: Page, delayMs = 0) {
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
    if (delayMs > 0) {
      await page.waitForTimeout(delayMs)
    }
    await route.continue()
  })
  return {
    get count() {
      return bodies.length
    },
    bodies,
  }
}

// Aborts every POST the browser makes, like a network failure.
async function abortPosts(page: Page) {
  await page.route('**/*', async (route) => {
    const request = route.request()
    const isTraffic =
      request.method() === 'POST' && !request.url().includes('/__tsd/')
    if (!isTraffic) {
      await route.continue()
      return
    }
    await route.abort('connectionfailed')
  })
}

// Asserts that the add assignment page shows the track not-found state.
async function expectTrackNotFound(page: Page, trackId: string) {
  await expect(page).toHaveURL(new RegExp(`${newAssignmentUrl(trackId)}$`))
  await expect(
    page.getByRole('heading', { name: 'Track not found' }),
  ).toBeVisible()
  await expect(
    page.getByText(
      'The track does not exist, was deleted, or belongs to another user.',
    ),
  ).toBeVisible()
}

test('shows the Add assignment heading and Tracks / Assignments / Add assignment breadcrumb', async ({
  context,
  page,
}) => {
  await signUp(context, '000 Assignment Breadcrumb Owner', 'admin')
  const track = await createTrack(context, 'Add Assignment Breadcrumb Track')

  await page.goto(newAssignmentUrl(track.id))

  await expect(
    page.getByRole('heading', { name: 'Add assignment' }),
  ).toBeVisible()
  const nav = page.getByRole('navigation', { name: 'Breadcrumb' })
  await expect(nav).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Tracks' })).toHaveAttribute(
    'href',
    '/tracks',
  )
  await expect(nav.getByRole('link', { name: 'Assignments' })).toHaveAttribute(
    'href',
    assignmentsUrl(track.id),
  )
  await expect(nav.getByRole('link')).toHaveCount(2)
  await expect(nav).toContainText('/')
  await expect(nav).toContainText('Assignments')
  await expect(nav).toContainText('Add assignment')
  await expect(nav.getByRole('link', { name: 'Add assignment' })).toHaveCount(0)
})

test('lists the users from the API in the user select', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, '000 Assignment Select Owner', 'admin')
  const track = await createTrack(context, 'Assignment User Select Track')
  const first = await createUser(browser, '000 Assignment Option One')
  const second = await createUser(browser, '000 Assignment Option Two')

  await page.goto(newAssignmentUrl(track.id))
  await waitForHydration(page)

  const select = userSelect(page)
  await expect(select).toBeVisible()
  const firstOption = select.locator('option', { hasText: first.email })
  await expect(firstOption).toHaveCount(1)
  await expect(firstOption).toContainText(first.name)
  const secondOption = select.locator('option', { hasText: second.email })
  await expect(secondOption).toHaveCount(1)
  await expect(secondOption).toContainText(second.name)
})

test('rejects an empty user without sending a request', async ({
  context,
  page,
}) => {
  await signUp(context, '000 Assignment Empty Owner', 'admin')
  const track = await createTrack(context, 'Empty Assignment Form Track')
  const posts = await trackPosts(page)

  await page.goto(newAssignmentUrl(track.id))
  await waitForHydration(page)
  await submitButton(page).click()

  await expect(page.getByText('Select a user.')).toBeVisible()
  await page.waitForTimeout(300)
  expect(posts.count).toBe(0)
})

test('creates an assignment without an active flag and shows it as current', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, '000 Assignment Create Owner', 'admin')
  const track = await createTrack(context, 'Create Assignment Track')
  const user = await createUser(browser, '000 Assignment Create User')
  const posts = await trackPosts(page)

  await page.goto(newAssignmentUrl(track.id))
  await waitForHydration(page)
  await expect(page.getByLabel(/active|current/i)).toHaveCount(0)
  await selectUser(page, user)
  await submitButton(page).click()

  await expect(
    toasterList(page).getByText('User assigned to this track'),
  ).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`${assignmentsUrl(track.id)}$`))
  const row = assignmentRow(page, user.email)
  await expect(row).toBeVisible()
  await expect(row).toContainText(user.name)
  await expect(row).toContainText(user.email)
  await expect(
    row.getByRole('cell', { name: 'Current', exact: true }),
  ).toBeVisible()
  expect(posts.count).toBe(1)
  expect(posts.bodies[0]).not.toContain('isActive')
})

test('shows the duplicate error toast and stays on the form', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, '000 Assignment Duplicate Owner', 'admin')
  const track = await createTrack(context, 'Duplicate Assignment Track')
  const user = await createUser(browser, '000 Assignment Duplicate User')
  await createAssignment(context, track.id, user.id)

  await page.goto(newAssignmentUrl(track.id))
  await waitForHydration(page)
  await selectUser(page, user)
  await submitButton(page).click()

  await expect(
    toasterList(page).getByText(
      'Assign user failed. The user may already have this track.',
    ),
  ).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`${newAssignmentUrl(track.id)}$`))
  await expect(
    page.getByRole('heading', { name: 'Add assignment' }),
  ).toBeVisible()
})

test('shows the error toast and keeps the selected user when the request fails', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, '000 Assignment Offline Owner', 'admin')
  const track = await createTrack(context, 'Offline Assignment Track')
  const user = await createUser(browser, '000 Assignment Offline User')
  await abortPosts(page)

  await page.goto(newAssignmentUrl(track.id))
  await waitForHydration(page)
  await selectUser(page, user)
  await submitButton(page).click()

  await expect(
    toasterList(page).getByText(
      'Assign user failed. The user may already have this track.',
    ),
  ).toBeVisible()
  await expect(userSelect(page)).toHaveValue(user.id)
  await expect(page).toHaveURL(new RegExp(`${newAssignmentUrl(track.id)}$`))
})

test('disables the button, shows a spinner, and sends one request on a double submit', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, '000 Assignment Double Owner', 'admin')
  const track = await createTrack(context, 'Double Assignment Track')
  const user = await createUser(browser, '000 Assignment Double User')
  const posts = await trackPosts(page, 750)

  await page.goto(newAssignmentUrl(track.id))
  await waitForHydration(page)
  await selectUser(page, user)
  const button = submitButton(page)

  // Two clicks in the same tick, before React re-renders with disabled.
  await button.evaluate((el) => {
    const target = el as HTMLButtonElement
    target.click()
    target.click()
  })

  await expect(button).toBeDisabled()
  await expect(button.locator('.animate-spin')).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`${assignmentsUrl(track.id)}$`))
  expect(posts.count).toBe(1)
})

test('shows Track not found for an unknown track', async ({
  context,
  page,
}) => {
  await signUp(context, '000 Assignment Unknown Track Owner')
  const trackId = crypto.randomUUID()

  await page.goto(newAssignmentUrl(trackId))

  await expectTrackNotFound(page, trackId)
})

test('shows Track not found for a soft-deleted track', async ({
  context,
  page,
}) => {
  await signUp(context, '000 Assignment Deleted Track Owner')
  const track = await createTrack(context, 'Deleted Assignment Form Track')
  await deleteTrack(context, track.id)

  await page.goto(newAssignmentUrl(track.id))

  await expectTrackNotFound(page, track.id)
})

test('shows Track not found for a track of another user', async ({
  browser,
  context,
  page,
}) => {
  const other = await browser.newContext()
  await signUp(context, '000 Assignment Foreign Track Owner')
  await signUp(other, '000 Assignment Foreign Track User')
  const foreign = await createTrack(other, 'Foreign Assignment Form Track')
  await other.close()

  await page.goto(newAssignmentUrl(foreign.id))

  await expectTrackNotFound(page, foreign.id)
})
