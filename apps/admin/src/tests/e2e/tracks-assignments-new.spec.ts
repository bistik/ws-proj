import { expect, test } from '@playwright/test'
import type {
  APIRequestContext,
  Browser,
  BrowserContext,
  Page,
  Route,
} from '@playwright/test'

import { TURNSTILE_TEST_TOKEN } from '../captcha'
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

// The search input of the user picker.
function userSearchInput(page: Page) {
  return page.getByLabel(/search/i).or(page.getByPlaceholder(/search/i))
}

// Signs up one user through the API without a browser context.
async function createUserThroughApi(
  request: APIRequestContext,
  name: string,
  email = `e2e-${crypto.randomUUID()}@example.com`,
) {
  const res = await request.post(`${API_URL}/api/auth/sign-up/email`, {
    headers: {
      Origin: ADMIN_URL,
      'x-captcha-response': TURNSTILE_TEST_TOKEN,
    },
    data: { name, email, password: 'password123' },
  })
  expect(res.status()).toBe(200)
  const body = (await res.json()) as { user: { id: string } }
  const verifyRes = await request.post(`${API_URL}/api/dev/verify-user`, {
    headers: { Origin: ADMIN_URL },
    data: { userId: body.user.id },
  })
  expect(verifyRes.status()).toBe(204)
  return { id: body.user.id, name, email }
}

// The dev server encodes the server function file and export in base64url.
function isListUsersRequest(url: string) {
  const pathname = new URL(url).pathname
  const id = pathname.slice(pathname.lastIndexOf('/') + 1)
  const decoded = Buffer.from(id, 'base64url').toString('utf8')
  return decoded.includes('listUsers_createServerFn_handler')
}

type SerovalNode = {
  s?: unknown
  p?: { k?: string[]; v?: SerovalNode[] }
}

// Decode the small seroval tree that the GET server function sends.
function serovalValue(node: SerovalNode | undefined): unknown {
  if (node === undefined) {
    return undefined
  }
  if (Object.hasOwn(node, 's')) {
    return node.s
  }
  const keys = node.p?.k
  const values = node.p?.v
  if (!Array.isArray(keys) || !Array.isArray(values)) {
    return undefined
  }
  const value: Record<string, unknown> = {}
  keys.forEach((key, index) => {
    value[key] = serovalValue(values[index])
  })
  return value
}

// Read the listUsers input from one GET server function URL.
function listUsersInput(url: string) {
  const payload = new URL(url).searchParams.get('payload')
  if (!payload) {
    return {}
  }
  try {
    const parsed = JSON.parse(payload) as { t?: SerovalNode }
    const root = serovalValue(parsed.t) as
      { data?: Record<string, unknown> } | undefined
    return root?.data ?? {}
  } catch {
    return {}
  }
}

// Records every GET server function request that lists users.
async function collectListUsersRequests(page: Page) {
  const requests: string[] = []
  await page.route('**/_serverFn/**', async (route) => {
    const request = route.request()
    if (request.method() === 'GET' && isListUsersRequest(request.url())) {
      requests.push(request.url())
    }
    await route.continue()
  })
  return requests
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

test('creates a pending assignment without an active flag', async ({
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
    row.getByRole('cell', { name: 'Not current', exact: true }),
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

test('skips the user search for fewer than 2 trimmed characters and keeps the options', async ({
  browser,
  context,
  page,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8)
  await signUp(context, '! Search Short Owner', 'admin')
  const track = await createTrack(context, 'Short Search Track')
  const keep = await createUser(browser, `! Search Keep Option ${suffix}`)

  await page.goto(newAssignmentUrl(track.id))
  await waitForHydration(page)
  const select = userSelect(page)
  await expect(select.locator('option', { hasText: keep.email })).toHaveCount(1)

  const requests = await collectListUsersRequests(page)
  const input = userSearchInput(page)
  await expect(input).toBeVisible()
  await input.fill('  a  ')
  await page.waitForTimeout(700)
  expect(requests).toHaveLength(0)
  await expect(select.locator('option', { hasText: keep.email })).toHaveCount(1)

  await input.fill('')
  await page.waitForTimeout(700)
  expect(requests).toHaveLength(0)
  await expect(select.locator('option', { hasText: keep.email })).toHaveCount(1)
})

test('debounces the user search and sends one request 500 ms after the last keystroke', async ({
  context,
  page,
}) => {
  await signUp(context, 'Search Debounce Owner', 'admin')
  const track = await createTrack(context, 'Debounce Search Track')

  await page.goto(newAssignmentUrl(track.id))
  await waitForHydration(page)
  const input = userSearchInput(page)
  await expect(input).toBeVisible()

  const requests = await collectListUsersRequests(page)
  await input.pressSequentially('abc', { delay: 50 })
  await page.waitForTimeout(300)
  expect(requests).toHaveLength(0)
  await expect.poll(() => requests.length, { timeout: 2000 }).toBe(1)
  const data = listUsersInput(requests[0] ?? '')
  expect(data.search).toBe('abc')
  expect(data.searchField).toBe('name')

  await page.waitForTimeout(600)
  expect(requests).toHaveLength(1)
})

test('searches users by name without an @ and finds matching users', async ({
  browser,
  context,
  page,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8)
  const token = `people${suffix}`
  await signUp(context, 'Search Name Owner', 'admin')
  const track = await createTrack(context, 'Name Search Track')
  const first = await createUser(browser, `${token} One`)
  const second = await createUser(browser, `${token} Two`)

  await page.goto(newAssignmentUrl(track.id))
  await waitForHydration(page)
  const input = userSearchInput(page)
  await expect(input).toBeVisible()
  const requests = await collectListUsersRequests(page)

  await input.fill(`  ${token}  `)
  await expect.poll(() => requests.length, { timeout: 3000 }).toBe(1)
  const data = listUsersInput(requests[0] ?? '')
  expect(data.search).toBe(token)
  expect(data.searchField).toBe('name')

  const select = userSelect(page)
  await expect(select.locator('option', { hasText: first.email })).toHaveCount(
    1,
  )
  await expect(select.locator('option', { hasText: second.email })).toHaveCount(
    1,
  )
})

test('searches users by email with an @ and finds a user beyond the first 100', async ({
  context,
  page,
  request,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8)
  const targetName = `zzzz Beyond Target ${suffix}`
  const targetEmail = `beyond-${suffix}@example.com`
  await signUp(context, 'Search Beyond Owner', 'admin')
  const track = await createTrack(context, 'Beyond Search Track')

  await page.goto(newAssignmentUrl(track.id))
  await waitForHydration(page)
  await expect(userSearchInput(page)).toBeVisible()

  // 100 names sort before the target, so the first 100 users omit it.
  for (let index = 0; index < 100; index += 1) {
    const bulk = await createUserThroughApi(
      request,
      `zzza Bulk ${String(index).padStart(3, '0')} ${suffix}`,
    )
    expect(bulk.id).toBeTruthy()
  }
  const target = await createUserThroughApi(request, targetName, targetEmail)
  expect(target.email).toBe(targetEmail)

  await page.reload()
  await waitForHydration(page)
  const select = userSelect(page)
  await expect(select.locator('option', { hasText: targetEmail })).toHaveCount(
    0,
  )

  const requests = await collectListUsersRequests(page)
  const input = userSearchInput(page)
  await expect(input).toBeVisible()
  await input.fill(targetEmail)
  await expect.poll(() => requests.length, { timeout: 3000 }).toBe(1)
  const data = listUsersInput(requests[0] ?? '')
  expect(data.search).toBe(targetEmail)
  expect(data.searchField).toBe('email')
  await expect(select.locator('option', { hasText: targetEmail })).toHaveCount(
    1,
  )
})

test('ignores an older user search response after a newer search starts', async ({
  browser,
  context,
  page,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8)
  const oldToken = `older${suffix}`
  const newToken = `newer${suffix}`
  await signUp(context, 'Search Race Owner', 'admin')
  const track = await createTrack(context, 'Race Search Track')
  const oldUser = await createUser(browser, `${oldToken} User`)
  const newUser = await createUser(browser, `${newToken} User`)

  await page.goto(newAssignmentUrl(track.id))
  await waitForHydration(page)
  const input = userSearchInput(page)
  await expect(input).toBeVisible()

  let oldRoute: Route | null = null
  await page.route('**/_serverFn/**', async (route) => {
    const request = route.request()
    if (request.method() === 'GET' && isListUsersRequest(request.url())) {
      const data = listUsersInput(request.url())
      if (data.search === oldToken) {
        oldRoute = route
        return
      }
      if (data.search === newToken) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            result: { users: [newUser], page: 1, limit: 100, total: 1 },
          }),
        })
        return
      }
    }
    await route.continue()
  })

  await input.fill(oldToken)
  await expect.poll(() => oldRoute !== null, { timeout: 3000 }).toBe(true)
  await input.fill(newToken)
  const select = userSelect(page)
  await expect(
    select.locator('option', { hasText: newUser.email }),
  ).toHaveCount(1)

  const stale = oldRoute as Route | null
  if (stale !== null) {
    try {
      await stale.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          result: { users: [oldUser], page: 1, limit: 100, total: 1 },
        }),
      })
      await page.waitForTimeout(200)
    } catch {
      // A canceled older request also does not replace newer results.
    }
  }
  await expect(
    select.locator('option', { hasText: newUser.email }),
  ).toHaveCount(1)
  await expect(
    select.locator('option', { hasText: oldUser.email }),
  ).toHaveCount(0)
})

test('clears the user search, reloads the first 100 users, and keeps the selected user', async ({
  browser,
  context,
  page,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8)
  const token = `clear${suffix}`
  await signUp(context, 'Search Clear Owner', 'admin')
  const track = await createTrack(context, 'Clear Search Track')
  const selected = await createUser(browser, `${token} Selected`)
  const first = await createUser(browser, `! Clear First ${suffix}`)

  await page.goto(newAssignmentUrl(track.id))
  await waitForHydration(page)
  const input = userSearchInput(page)
  await expect(input).toBeVisible()
  const clearButton = page.getByRole('button', { name: /clear/i })
  await expect(clearButton).toBeHidden()

  const requests = await collectListUsersRequests(page)
  await input.fill(token)
  await expect.poll(() => requests.length, { timeout: 3000 }).toBe(1)
  const select = userSelect(page)
  await selectUser(page, selected)
  await expect(clearButton).toBeVisible()

  const beforeClear = requests.length
  await clearButton.click()
  await expect(input).toHaveValue('')
  await expect
    .poll(() => requests.length, { timeout: 3000 })
    .toBe(beforeClear + 1)
  const data = listUsersInput(requests[beforeClear] ?? '')
  expect(data.search ?? null).toBeNull()
  expect(data.searchField ?? null).toBeNull()
  expect(data.page).toBe(1)
  expect(data.limit).toBe(100)

  await expect(select).toHaveValue(selected.id)
  await expect(
    select.locator('option', { hasText: selected.email }),
  ).toHaveCount(1)
  await expect(select.locator('option', { hasText: first.email })).toHaveCount(
    1,
  )
  await expect(clearButton).toBeHidden()
})

test('keeps the selected user as an option when the search does not include it', async ({
  browser,
  context,
  page,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8)
  const selectedToken = `picked${suffix}`
  const otherToken = `other${suffix}`
  await signUp(context, 'Search Selected Owner', 'admin')
  const track = await createTrack(context, 'Selected Search Track')
  const selected = await createUser(browser, `${selectedToken} User`)
  const other = await createUser(browser, `${otherToken} User`)

  await page.goto(newAssignmentUrl(track.id))
  await waitForHydration(page)
  const input = userSearchInput(page)
  await expect(input).toBeVisible()
  const select = userSelect(page)

  await input.fill(selectedToken)
  await selectUser(page, selected)
  await input.fill(otherToken)
  await expect(select.locator('option', { hasText: other.email })).toHaveCount(
    1,
  )

  await expect(select).toHaveValue(selected.id)
  await expect(
    select.locator('option', { hasText: selected.email }),
  ).toHaveCount(1)
})

test('shows an empty state when no users match the search', async ({
  context,
  page,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8)
  await signUp(context, 'Search Empty Owner', 'admin')
  const track = await createTrack(context, 'Empty Search Track')

  await page.goto(newAssignmentUrl(track.id))
  await waitForHydration(page)
  const input = userSearchInput(page)
  await expect(input).toBeVisible()

  await input.fill(`nomatch${suffix}`)
  await expect(
    page.getByText(/no (users|matches|matching|results)/i).first(),
  ).toBeVisible({ timeout: 5000 })
})

test('restores the initial users when the query drops below 2 characters after a search', async ({
  browser,
  context,
  page,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8)
  await signUp(context, 'Search Restore Owner', 'admin')
  const track = await createTrack(context, 'Restore Search Track')
  const keep = await createUser(browser, `! Restore Keep Option ${suffix}`)

  await page.goto(newAssignmentUrl(track.id))
  await waitForHydration(page)
  const input = userSearchInput(page)
  await expect(input).toBeVisible()
  const requests = await collectListUsersRequests(page)

  await input.fill(`nomatch${suffix}`)
  await expect.poll(() => requests.length, { timeout: 3000 }).toBe(1)
  await expect(page.getByText('No users match the search.')).toBeVisible()

  await input.fill('n')
  await expect.poll(() => requests.length, { timeout: 3000 }).toBe(2)
  const data = listUsersInput(requests[1] ?? '')
  expect(data.search ?? null).toBeNull()
  expect(data.searchField ?? null).toBeNull()
  expect(data.page).toBe(1)
  expect(data.limit).toBe(100)

  await expect(page.getByText('No users match the search.')).toHaveCount(0)
  const select = userSelect(page)
  await expect(select.locator('option', { hasText: keep.email })).toHaveCount(1)
})

test('shows an error message when the user search fails', async ({
  context,
  page,
}) => {
  await signUp(context, 'Search Failure Owner', 'admin')
  const track = await createTrack(context, 'Search Failure Track')

  await page.goto(newAssignmentUrl(track.id))
  await waitForHydration(page)
  await page.route('**/_serverFn/**', async (route) => {
    const request = route.request()
    if (
      request.method() === 'GET' &&
      isListUsersRequest(request.url()) &&
      listUsersInput(request.url()).search !== undefined
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ result: null }),
      })
      return
    }
    await route.continue()
  })

  const input = userSearchInput(page)
  await expect(input).toBeVisible()
  await input.fill('failuretoken')
  await expect(page.getByText('Could not load users. Try again.')).toBeVisible({
    timeout: 5000,
  })
})

test('shows an error message when the user search cannot clear', async ({
  context,
  page,
}) => {
  await signUp(context, 'Clear Failure Owner', 'admin')
  const track = await createTrack(context, 'Clear Failure Track')

  await page.goto(newAssignmentUrl(track.id))
  await waitForHydration(page)
  const input = userSearchInput(page)
  await expect(input).toBeVisible()
  await input.fill('cleartoken')
  await expect(page.getByText('No users match the search.')).toBeVisible({
    timeout: 5000,
  })
  await page.route('**/_serverFn/**', async (route) => {
    const request = route.request()
    if (
      request.method() === 'GET' &&
      isListUsersRequest(request.url()) &&
      listUsersInput(request.url()).search === undefined
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ result: null }),
      })
      return
    }
    await route.continue()
  })

  await page.getByRole('button', { name: /clear/i }).click()
  await expect(page.getByText('Could not load users. Try again.')).toBeVisible({
    timeout: 5000,
  })
})

test('keeps the selected user when a failed submit follows a search', async ({
  browser,
  context,
  page,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8)
  const selectedToken = `failsub${suffix}`
  const otherToken = `failother${suffix}`
  await signUp(context, 'Search Failed Owner', 'admin')
  const track = await createTrack(context, 'Failed Search Track')
  const selected = await createUser(browser, `${selectedToken} User`)
  const other = await createUser(browser, `${otherToken} User`)

  await page.goto(newAssignmentUrl(track.id))
  await waitForHydration(page)
  const input = userSearchInput(page)
  await expect(input).toBeVisible()
  await abortPosts(page)

  const select = userSelect(page)
  await input.fill(selectedToken)
  await selectUser(page, selected)
  await input.fill(otherToken)
  await expect(select.locator('option', { hasText: other.email })).toHaveCount(
    1,
  )

  await submitButton(page).click()
  await expect(
    toasterList(page).getByText(
      'Assign user failed. The user may already have this track.',
    ),
  ).toBeVisible()
  await expect(select).toHaveValue(selected.id)
  await expect(
    select.locator('option', { hasText: selected.email }),
  ).toHaveCount(1)
})
