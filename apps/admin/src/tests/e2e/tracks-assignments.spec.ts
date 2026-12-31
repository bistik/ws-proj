import { expect, test } from '@playwright/test'
import type { Browser, BrowserContext, Page } from '@playwright/test'

import { openActionsMenu, waitForHydration } from '../hydration'
import { signUp } from '../sign-up'
import { ADMIN_URL, API_URL } from '../urls'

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

// Signs up a separate user and keeps its session context open.
async function createUserWithContext(browser: Browser, name: string) {
  const other = await browser.newContext()
  const email = await signUp(other, name, 'admin')
  const res = await other.request.get(
    `${API_URL}/api/v1/users?search=${encodeURIComponent(email)}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const data = (await res.json()) as {
    users: { id: string; name: string; email: string }[]
  }
  const user = data.users.find((row) => row.email === email)
  if (user === undefined) {
    await other.close()
    throw new Error(`the created user ${email} is not in the user list`)
  }
  return { user, context: other }
}

// Signs up a separate user and returns its id, name, and email.
async function createUser(browser: Browser, name: string) {
  const created = await createUserWithContext(browser, name)
  await created.context.close()
  return created.user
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
  return (await res.json()) as { id: string; createdAt: string }
}

// Accepts one pending assignment as its target user.
async function acceptAssignment(context: BrowserContext, assignmentId: string) {
  const res = await context.request.patch(
    `${API_URL}/api/v1/tracks/assignments/${assignmentId}`,
    {
      headers: { Origin: ADMIN_URL },
      data: { status: 'accepted' },
    },
  )
  expect(res.status()).toBe(200)
}

// Soft deletes one track assignment through the API.
async function deleteAssignment(
  context: BrowserContext,
  trackId: string,
  assignmentId: string,
) {
  const res = await context.request.delete(
    `${API_URL}/api/v1/tracks/${trackId}/assignments/${assignmentId}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(204)
}

// The assignments page of one track.
function assignmentsUrl(trackId: string) {
  return `/tracks/${trackId}/assignments`
}

// The add assignment placeholder page of one track.
function newAssignmentUrl(trackId: string) {
  return `/tracks/${trackId}/assignments/new`
}

// The table row of one track on the list page.
function trackRow(page: Page, title: string) {
  return page.getByRole('table').locator('tbody tr').filter({ hasText: title })
}

// The table row of one assignment on the assignments page.
function assignmentRow(page: Page, text: string) {
  return page.getByRole('table').locator('tbody tr').filter({ hasText: text })
}

// Asserts that the assignments page shows the track not-found state.
async function expectTrackNotFound(page: Page, trackId: string) {
  await expect(page).toHaveURL(new RegExp(`${assignmentsUrl(trackId)}$`))
  await expect(
    page.getByRole('heading', { name: 'Track not found' }),
  ).toBeVisible()
  await expect(
    page.getByText(
      'The track does not exist, was deleted, or belongs to another user.',
    ),
  ).toBeVisible()
}

// Asserts that the add assignment page shows the form, not the placeholder.
async function expectAddAssignmentForm(page: Page) {
  await expect(
    page.getByRole('heading', { name: 'Add assignment' }),
  ).toBeVisible()
  await expect(page.getByRole('combobox', { name: /user/i })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Assign user' })).toBeVisible()
  await expect(
    page.getByText('Assignment creation is not implemented yet.'),
  ).toHaveCount(0)
}

// The dev server encodes the server function file and export in base64url.
function isGetTrackRequest(url: string) {
  const pathname = new URL(url).pathname
  const id = pathname.slice(pathname.lastIndexOf('/') + 1)
  const decoded = Buffer.from(id, 'base64url').toString('utf8')
  return decoded.includes('getTrack_createServerFn_handler')
}

// True for the server function request that lists the assignments.
function isListTrackAssignmentsRequest(url: string) {
  const pathname = new URL(url).pathname
  const id = pathname.slice(pathname.lastIndexOf('/') + 1)
  const decoded = Buffer.from(id, 'base64url').toString('utf8')
  return decoded.includes('listTrackAssignments_createServerFn_handler')
}

test('opens the assignments page from the Assignments menu item', async ({
  context,
  page,
}) => {
  await signUp(context, 'Assignments Menu User')
  const track = await createTrack(context, 'Assignments Menu Track')

  await page.goto('/tracks')

  await openActionsMenu(page, trackRow(page, 'Assignments Menu Track'))
  const item = page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Assignments', exact: true })
  await expect(item).toBeVisible()
  await waitForHydration(page, item)
  await item.click()

  await expect(page).toHaveURL(new RegExp(`${assignmentsUrl(track.id)}$`))
  await expect(page.getByRole('heading', { name: 'Assignments' })).toBeVisible()
})

test('opens the add assignment form from the Add assignment menu item', async ({
  context,
  page,
}) => {
  await signUp(context, 'Add Assignment Menu User', 'admin')
  const track = await createTrack(context, 'Add Assignment Menu Track')

  await page.goto('/tracks')

  await openActionsMenu(page, trackRow(page, 'Add Assignment Menu Track'))
  const item = page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Add assignment', exact: true })
  await expect(item).toBeVisible()
  await waitForHydration(page, item)
  await item.click()

  await expect(page).toHaveURL(new RegExp(`${newAssignmentUrl(track.id)}$`))
  await expectAddAssignmentForm(page)
})

test('shows the Tracks / Assignments breadcrumb', async ({ context, page }) => {
  await signUp(context, 'Assignments Breadcrumb User')
  const track = await createTrack(context, 'Breadcrumb Assignment Track')

  await page.goto(assignmentsUrl(track.id))

  const nav = page.getByRole('navigation', { name: 'Breadcrumb' })
  await expect(nav).toBeVisible()
  const tracksLink = nav.getByRole('link', { name: 'Tracks' })
  await expect(tracksLink).toHaveAttribute('href', '/tracks')
  await expect(nav).toContainText('/')
  await expect(nav).toContainText('Assignments')
  await expect(nav.getByRole('link')).toHaveCount(1)
  await expect(nav.getByRole('link', { name: 'Assignments' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Assignments' })).toBeVisible()
})

test('lists assignment rows with User, State, Current, and Created columns', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Assignments List Owner', 'admin')
  const track = await createTrack(context, 'Assignments List Track')
  const activeUser = await createUserWithContext(
    browser,
    'Assigned Active User',
  )
  const inactiveUser = await createUser(browser, 'Assigned Inactive User')
  const active = await createAssignment(context, track.id, activeUser.user.id)
  const inactive = await createAssignment(context, track.id, inactiveUser.id)
  await acceptAssignment(activeUser.context, active.id)
  await activeUser.context.close()

  await page.goto(assignmentsUrl(track.id))

  const table = page.getByRole('table')
  await expect(table).toBeVisible()
  await expect(table.locator('thead th')).toHaveText([
    'User',
    'State',
    'Current',
    'Created',
  ])

  const activeRow = assignmentRow(page, activeUser.user.email)
  await expect(activeRow).toContainText(activeUser.user.name)
  await expect(activeRow).toContainText(activeUser.user.email)
  await expect(
    activeRow.getByRole('cell', { name: 'Accepted', exact: true }),
  ).toBeVisible()
  await expect(
    activeRow.getByRole('cell', { name: 'Current', exact: true }),
  ).toBeVisible()
  await expect(activeRow).toContainText(active.createdAt.slice(0, 10))

  const inactiveRow = assignmentRow(page, inactiveUser.email)
  await expect(inactiveRow).toContainText(inactiveUser.name)
  await expect(inactiveRow).toContainText(inactiveUser.email)
  await expect(
    inactiveRow.getByRole('cell', { name: 'Pending', exact: true }),
  ).toBeVisible()
  await expect(
    inactiveRow.getByRole('cell', { name: 'Not current', exact: true }),
  ).toBeVisible()
  await expect(inactiveRow).toContainText(inactive.createdAt.slice(0, 10))
})

test('clears the previous current mark when the same student gets a new assignment', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Assignments Switch Owner', 'admin')
  const firstTrack = await createTrack(context, 'Current Switch First Track')
  const secondTrack = await createTrack(context, 'Current Switch Second Track')
  const user = await createUserWithContext(browser, 'Current Switch User')
  const first = await createAssignment(context, firstTrack.id, user.user.id)
  const second = await createAssignment(context, secondTrack.id, user.user.id)
  await acceptAssignment(user.context, first.id)
  await acceptAssignment(user.context, second.id)
  await user.context.close()

  await page.goto(assignmentsUrl(firstTrack.id))
  const firstRow = assignmentRow(page, user.user.email)
  await expect(
    firstRow.getByRole('cell', { name: 'Not current', exact: true }),
  ).toBeVisible()

  await page.goto(assignmentsUrl(secondTrack.id))
  const secondRow = assignmentRow(page, user.user.email)
  await expect(
    secondRow.getByRole('cell', { name: 'Current', exact: true }),
  ).toBeVisible()
})

test('shows only the assignment rows of the selected track', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Assignments Scope Owner', 'admin')
  const firstTrack = await createTrack(context, 'Scoped Track One')
  const secondTrack = await createTrack(context, 'Scoped Track Two')
  const firstUser = await createUser(browser, 'Scoped User One')
  const secondUser = await createUser(browser, 'Scoped User Two')
  await createAssignment(context, firstTrack.id, firstUser.id)
  await createAssignment(context, secondTrack.id, secondUser.id)

  await page.goto(assignmentsUrl(firstTrack.id))

  const table = page.getByRole('table')
  await expect(table).toBeVisible()
  await expect(assignmentRow(page, firstUser.email)).toBeVisible()
  await expect(assignmentRow(page, secondUser.email)).toHaveCount(0)
})

test('hides soft-deleted assignment rows', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Assignments Deleted Row Owner', 'admin')
  const track = await createTrack(context, 'Deleted Assignment Track')
  const user = await createUser(browser, 'Deleted Assignment User')
  const assignment = await createAssignment(context, track.id, user.id)
  await deleteAssignment(context, track.id, assignment.id)

  await page.goto(assignmentsUrl(track.id))

  await expect(page.getByRole('heading', { name: 'Assignments' })).toBeVisible()
  const table = page.getByRole('table')
  await expect(table).toBeVisible()
  await expect(assignmentRow(page, user.email)).toHaveCount(0)
})

test('shows the empty state for a track with no assignments', async ({
  context,
  page,
}) => {
  await signUp(context, 'Assignments Empty Owner')
  const track = await createTrack(context, 'Empty Assignments Track')

  await page.goto(assignmentsUrl(track.id))

  const cell = page.getByRole('table').locator('tbody td')
  await expect(cell).toHaveText('No users assigned to this track yet.')
  await expect(cell).toHaveAttribute('colspan', '4')
})

test('opens the add assignment form from the Assign user to this track link', async ({
  context,
  page,
}) => {
  await signUp(context, 'Assignments Link Owner', 'admin')
  const track = await createTrack(context, 'Assignments Link Track')

  await page.goto(assignmentsUrl(track.id))

  const link = page.getByRole('link', { name: 'Assign user to this track' })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', newAssignmentUrl(track.id))
  await expect(link).toHaveClass(/underline/)
  await link.click()

  await expect(page).toHaveURL(new RegExp(`${newAssignmentUrl(track.id)}$`))
  await expectAddAssignmentForm(page)
})

test('shows Track not found for an unknown track', async ({
  context,
  page,
}) => {
  await signUp(context, 'Assignments Unknown Track Owner')
  const trackId = crypto.randomUUID()

  await page.goto(assignmentsUrl(trackId))

  await expectTrackNotFound(page, trackId)
})

test('shows Track not found for a soft-deleted track', async ({
  context,
  page,
}) => {
  await signUp(context, 'Assignments Deleted Track Owner')
  const track = await createTrack(context, 'Deleted Assignment List Track')
  await deleteTrack(context, track.id)

  await page.goto(assignmentsUrl(track.id))

  await expectTrackNotFound(page, track.id)
})

test('shows Track not found for a track of another user', async ({
  browser,
  context,
  page,
}) => {
  const other = await browser.newContext()
  await signUp(context, 'Assignments Foreign Track Owner')
  await signUp(other, 'Assignments Foreign Track User')
  const foreign = await createTrack(other, 'Foreign Assignments Track')
  await other.close()

  await page.goto(assignmentsUrl(foreign.id))

  await expectTrackNotFound(page, foreign.id)
})

test('shows a hint when the track has more assignments than the page shows', async ({
  context,
  page,
}) => {
  await signUp(context, 'Assignments Hidden Owner')
  const track = await createTrack(context, 'Many Assignments Track')

  await page.goto('/tracks')
  await page.route('**/_serverFn/**', async (route) => {
    const request = route.request()
    if (request.method() === 'GET' && isGetTrackRequest(request.url())) {
      await route.continue()
      return
    }
    if (
      request.method() === 'GET' &&
      isListTrackAssignmentsRequest(request.url())
    ) {
      // The page shows up to 100 rows. A total of 101 leaves one hidden.
      const rows = Array.from({ length: 100 }, (_, index) => ({
        id: `assignment-${index + 1}`,
        userId: `user-${index + 1}`,
        userName: `Bulk User ${index + 1}`,
        userEmail: `user-${index + 1}@example.com`,
        trackId: track.id,
        trackTitle: track.title,
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }))
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          result: {
            assignments: rows,
            page: 1,
            limit: 100,
            total: 101,
          },
        }),
      })
      return
    }
    await route.continue()
  })

  await openActionsMenu(page, trackRow(page, 'Many Assignments Track'))
  const item = page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Assignments', exact: true })
  await expect(item).toBeVisible()
  await waitForHydration(page, item)
  await item.click()

  const table = page.getByRole('table')
  await expect(table.locator('tbody tr')).toHaveCount(100)
  await expect(page.getByText('And 1 more assignment.')).toBeVisible()
})

test('shows an error message when the assignment list fails to load', async ({
  context,
  page,
}) => {
  await signUp(context, 'Assignments Failure Owner')
  await createTrack(context, 'Assignments Failure Track')

  await page.goto('/tracks')
  await page.route('**/_serverFn/**', async (route) => {
    const request = route.request()
    if (request.method() === 'GET' && isGetTrackRequest(request.url())) {
      await route.continue()
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ result: null }),
    })
  })

  await openActionsMenu(page, trackRow(page, 'Assignments Failure Track'))
  const item = page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Assignments', exact: true })
  await expect(item).toBeVisible()
  await waitForHydration(page, item)
  await item.click()

  await expect(
    page.getByRole('heading', { name: 'Assignments Failure Track' }),
  ).toBeVisible()
  await expect(
    page.getByText('Could not load the assignments. Try again.'),
  ).toBeVisible()
  await expect(
    page.getByText('No users assigned to this track yet.'),
  ).toHaveCount(0)
})
