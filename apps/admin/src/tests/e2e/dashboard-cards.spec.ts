import { expect, test } from '@playwright/test'
import type { Browser, BrowserContext, Page } from '@playwright/test'

import { waitForHydration } from '../hydration'
import { signUp } from '../sign-up'
import { toasterList } from '../toaster'
import { ADMIN_URL, API_URL } from '../urls'

type CreatedUser = {
  id: string
  name: string
  email: string
  context: BrowserContext
}

type Notification = {
  id: string
  type: string
  entityId: string
  readAt: string | null
}

// Reads the signed-in user of a browser context.
async function sessionUser(context: BrowserContext) {
  const res = await context.request.get(`${API_URL}/api/auth/get-session`)
  expect(res.status()).toBe(200)
  const body = (await res.json()) as {
    user: { id: string; name: string; email: string }
  }
  return body.user
}

// Signs up a teacher in a new context and keeps it open for the test.
async function createUser(browser: Browser, name: string): Promise<CreatedUser> {
  const context = await browser.newContext()
  const email = await signUp(context, name, 'teacher')
  const user = await sessionUser(context)
  return { id: user.id, name, email, context }
}

// Sends one pending follow request and returns its id.
async function requestFollow(requester: BrowserContext, addresseeId: string) {
  const res = await requester.request.post(`${API_URL}/api/v1/follows`, {
    headers: { Origin: ADMIN_URL },
    data: { addresseeId },
  })
  expect(res.status()).toBe(201)
  return ((await res.json()) as { id: string }).id
}

// Accepts one pending follow request as its addressee.
async function acceptFollow(addressee: BrowserContext, followId: string) {
  const res = await addressee.request.patch(
    `${API_URL}/api/v1/follows/${followId}`,
    { headers: { Origin: ADMIN_URL }, data: { accepted: true } },
  )
  expect(res.status()).toBe(200)
}

// Deletes one pending follow request.
async function deleteFollow(context: BrowserContext, followId: string) {
  const res = await context.request.delete(
    `${API_URL}/api/v1/follows/${followId}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(204)
}

// Creates one accepted mutual follow with the page user as addressee.
async function mutualFollow(
  pageContext: BrowserContext,
  pageUserId: string,
  otherContext: BrowserContext,
) {
  const followId = await requestFollow(otherContext, pageUserId)
  await acceptFollow(pageContext, followId)
}

// Creates one track owned by the given context.
async function createTrack(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/tracks`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; title: string }
}

// Shares one owned track with a target user and returns the share id.
async function shareTrack(
  owner: BrowserContext,
  trackId: string,
  userId: string,
) {
  const res = await owner.request.post(
    `${API_URL}/api/v1/tracks/${trackId}/assignments`,
    { headers: { Origin: ADMIN_URL }, data: { userId } },
  )
  expect(res.status()).toBe(201)
  return ((await res.json()) as { id: string }).id
}

// Accepts one pending track share as its target user.
async function acceptShare(target: BrowserContext, assignmentId: string) {
  const res = await target.request.patch(
    `${API_URL}/api/v1/tracks/assignments/${assignmentId}`,
    { headers: { Origin: ADMIN_URL }, data: { status: 'accepted' } },
  )
  expect(res.status()).toBe(200)
}

// Declines one pending track share as its target user.
async function declineShare(target: BrowserContext, assignmentId: string) {
  const res = await target.request.patch(
    `${API_URL}/api/v1/tracks/assignments/${assignmentId}`,
    { headers: { Origin: ADMIN_URL }, data: { status: 'declined' } },
  )
  expect(res.status()).toBe(204)
}

// Reads the notifications of the signed-in user of one context.
async function notifications(context: BrowserContext) {
  const res = await context.request.get(`${API_URL}/api/v1/notifications`)
  expect(res.status()).toBe(200)
  const body = (await res.json()) as { notifications: Notification[] }
  return body.notifications
}

// Reads one page of accepted follows of the signed-in user.
async function acceptedFollowIds(context: BrowserContext) {
  const res = await context.request.get(
    `${API_URL}/api/v1/follows?view=accepted&limit=100`,
  )
  expect(res.status()).toBe(200)
  const body = (await res.json()) as { follows: { id: string }[] }
  return body.follows.map((row) => row.id)
}

// Reads one page of outgoing pending follows of the signed-in user.
async function outgoingFollowIds(context: BrowserContext) {
  const res = await context.request.get(
    `${API_URL}/api/v1/follows?view=outgoing&limit=100`,
  )
  expect(res.status()).toBe(200)
  const body = (await res.json()) as { follows: { id: string }[] }
  return body.follows.map((row) => row.id)
}

// Reads one page of outgoing pending track shares of the signed-in user.
async function outgoingShareIds(context: BrowserContext) {
  const res = await context.request.get(
    `${API_URL}/api/v1/tracks/assignments/outgoing?limit=100`,
  )
  expect(res.status()).toBe(200)
  const body = (await res.json()) as { assignments: { id: string }[] }
  return body.assignments.map((row) => row.id)
}

// Waits for a button to be ready and clicks it.
async function clickAction(page: Page, name: string) {
  const button = page.getByRole('button', { name, exact: true })
  await expect(button).toBeVisible()
  await waitForHydration(page, button)
  await button.click()
}

test('shows an incoming follow request card with Accept and Decline', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Incoming Follow Card User')
  const user = await sessionUser(context)
  const requester = await createUser(browser, 'Incoming Follow Requester')
  await requestFollow(requester.context, user.id)

  await page.goto('/dashboard')

  await expect(
    page.getByRole('heading', { name: 'Notifications' }),
  ).toBeVisible()
  const message = 'Incoming Follow Requester sent you a follow request.'
  await expect(page.getByText(message)).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Accept', exact: true })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Decline', exact: true })).toHaveCount(1)

  await requester.context.close()
})

test('accepts an incoming follow request and refreshes the cards', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Accept Follow Card User')
  const user = await sessionUser(context)
  const requester = await createUser(browser, 'Accept Follow Requester')
  const followId = await requestFollow(requester.context, user.id)

  await page.goto('/dashboard')
  await expect(
    page.getByRole('heading', { name: 'Notifications' }),
  ).toBeVisible()
  const message = 'Accept Follow Requester sent you a follow request.'
  await expect(page.getByText(message)).toBeVisible()
  await clickAction(page, 'Accept')

  await expect(page.getByText(message)).toHaveCount(0)
  await expect
    .poll(() => acceptedFollowIds(context))
    .toContain(followId)
  await expect
    .poll(async () =>
      (await notifications(requester.context)).some(
        (row) =>
          row.type === 'follow_request_accepted' && row.entityId === followId,
      ),
    )
    .toBe(true)

  await requester.context.close()
})

test('declines an incoming follow request and refreshes the cards', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Decline Follow Card User')
  const user = await sessionUser(context)
  const requester = await createUser(browser, 'Decline Follow Requester')
  const followId = await requestFollow(requester.context, user.id)

  await page.goto('/dashboard')
  await expect(
    page.getByRole('heading', { name: 'Notifications' }),
  ).toBeVisible()
  const message = 'Decline Follow Requester sent you a follow request.'
  await expect(page.getByText(message)).toBeVisible()
  await clickAction(page, 'Decline')

  await expect(page.getByText(message)).toHaveCount(0)
  await expect
    .poll(async () =>
      (await notifications(requester.context)).some(
        (row) =>
          row.type === 'follow_request_declined' && row.entityId === followId,
      ),
    )
    .toBe(true)

  await requester.context.close()
})

test('cancels an outgoing follow request and removes the card', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Outgoing Follow Card User')
  const other = await createUser(browser, 'Outgoing Follow Target')
  const followId = await requestFollow(context, other.id)

  await page.goto('/dashboard')
  await expect(
    page.getByRole('heading', { name: 'Notifications' }),
  ).toBeVisible()
  const message = 'Follow request to Outgoing Follow Target is pending.'
  await expect(page.getByText(message)).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Cancel', exact: true }),
  ).toHaveCount(1)
  await clickAction(page, 'Cancel')

  await expect(page.getByText(message)).toHaveCount(0)
  await expect
    .poll(() => outgoingFollowIds(context))
    .not.toContain(followId)

  await other.context.close()
})

test('shows an incoming track share card with the track title and actions', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Incoming Share Card User')
  const user = await sessionUser(context)
  const owner = await createUser(browser, 'Incoming Share Owner')
  await mutualFollow(context, user.id, owner.context)
  const track = await createTrack(
    owner.context,
    'Incoming Dashboard Share Track',
  )
  await shareTrack(owner.context, track.id, user.id)

  await page.goto('/dashboard')

  await expect(
    page.getByRole('heading', { name: 'Notifications' }),
  ).toBeVisible()
  const message =
    'Incoming Share Owner shared Incoming Dashboard Share Track with you.'
  await expect(page.getByText(message)).toHaveCount(1)
  await expect(
    page.getByRole('button', { name: 'Accept', exact: true }),
  ).toHaveCount(1)
  await expect(
    page.getByRole('button', { name: 'Decline', exact: true }),
  ).toHaveCount(1)

  await owner.context.close()
})

test('shows an outgoing track share card with the target name and Cancel', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Outgoing Share Card User')
  const user = await sessionUser(context)
  const target = await createUser(browser, 'Outgoing Share Target')
  await mutualFollow(context, user.id, target.context)
  const track = await createTrack(context, 'Outgoing Dashboard Share Track')
  const shareId = await shareTrack(context, track.id, target.id)

  await page.goto('/dashboard')
  await expect(
    page.getByRole('heading', { name: 'Notifications' }),
  ).toBeVisible()
  const message =
    'You shared Outgoing Dashboard Share Track with Outgoing Share Target.'
  await expect(page.getByText(message)).toHaveCount(1)
  await expect(
    page.getByRole('button', { name: 'Cancel', exact: true }),
  ).toHaveCount(1)
  await clickAction(page, 'Cancel')

  await expect(page.getByText(message)).toHaveCount(0)
  await expect
    .poll(() => outgoingShareIds(context))
    .not.toContain(shareId)

  await target.context.close()
})

test('shows accept and decline result notifications as cards without actions', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Result Notification User')
  const user = await sessionUser(context)
  const followAcceptActor = await createUser(browser, 'Alice Follow Accept')
  const followDeclineActor = await createUser(browser, 'Bob Follow Decline')
  const shareAcceptActor = await createUser(browser, 'Carol Share Accept')
  const shareDeclineActor = await createUser(browser, 'Dave Share Decline')

  const acceptedFollowId = await requestFollow(
    context,
    followAcceptActor.id,
  )
  await acceptFollow(followAcceptActor.context, acceptedFollowId)
  const declinedFollowId = await requestFollow(
    context,
    followDeclineActor.id,
  )
  await deleteFollow(followDeclineActor.context, declinedFollowId)

  await mutualFollow(context, user.id, shareAcceptActor.context)
  await mutualFollow(context, user.id, shareDeclineActor.context)
  const track = await createTrack(context, 'Result Share Track')
  const acceptedShareId = await shareTrack(
    context,
    track.id,
    shareAcceptActor.id,
  )
  await acceptShare(shareAcceptActor.context, acceptedShareId)
  const declinedShareId = await shareTrack(
    context,
    track.id,
    shareDeclineActor.id,
  )
  await declineShare(shareDeclineActor.context, declinedShareId)

  await page.goto('/dashboard')

  await expect(
    page.getByRole('heading', { name: 'Notifications' }),
  ).toBeVisible()
  await expect(
    page.getByText('Alice Follow Accept accepted your follow request.'),
  ).toBeVisible()
  await expect(
    page.getByText('Bob Follow Decline declined your follow request.'),
  ).toBeVisible()
  await expect(
    page.getByText(new RegExp('Carol Share Accept.*accepted', 'i')),
  ).toBeVisible()
  await expect(
    page.getByText(new RegExp('Dave Share Decline.*declined', 'i')),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: /^(Accept|Decline|Cancel)$/ }),
  ).toHaveCount(0)

  for (const actor of [
    followAcceptActor,
    followDeclineActor,
    shareAcceptActor,
    shareDeclineActor,
  ]) {
    await actor.context.close()
  }
})

test('marks unread notifications read when the dashboard loads', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Mark Read Card User')
  const user = await sessionUser(context)
  const requester = await createUser(browser, 'Mark Read Requester')
  const followId = await requestFollow(requester.context, user.id)

  const before = await notifications(context)
  const unread = before.find(
    (row) => row.type === 'follow_request' && row.entityId === followId,
  )
  expect(unread?.readAt).toBeNull()

  await page.goto('/dashboard')
  await expect(
    page.getByRole('heading', { name: 'Notifications' }),
  ).toBeVisible()
  await expect(
    page.getByText('Mark Read Requester sent you a follow request.'),
  ).toBeVisible()

  await expect
    .poll(async () => {
      const rows = await notifications(context)
      return rows.find((row) => row.id === unread?.id)?.readAt ?? null
    })
    .not.toBeNull()

  await requester.context.close()
})

test('does not mark notifications read when the dashboard link is preloaded', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Preload Dashboard Card User')
  const user = await sessionUser(context)
  const requester = await createUser(browser, 'Preload Dashboard Requester')
  const followId = await requestFollow(requester.context, user.id)

  const before = await notifications(context)
  const unread = before.find(
    (row) => row.type === 'follow_request' && row.entityId === followId,
  )
  expect(unread?.readAt).toBeNull()

  await page.goto('/profile')
  const link = page.getByRole('link', { name: 'Admin' })
  await expect(link).toBeVisible()
  await waitForHydration(page, link)
  await link.hover()
  await page.waitForLoadState('networkidle')

  const afterPreload = await notifications(context)
  expect(afterPreload.find((row) => row.id === unread?.id)?.readAt).toBeNull()

  await link.click()
  await expect(
    page.getByRole('heading', { name: 'Notifications' }),
  ).toBeVisible()
  await expect
    .poll(async () => {
      const rows = await notifications(context)
      return rows.find((row) => row.id === unread?.id)?.readAt ?? null
    })
    .not.toBeNull()

  await requester.context.close()
})

test('shows the empty state when there are no cards', async ({
  context,
  page,
}) => {
  await signUp(context, 'Empty Dashboard Card User')

  await page.goto('/dashboard')

  await expect(
    page.getByRole('heading', { name: 'Notifications' }),
  ).toBeVisible()
  await expect(
    page.getByText(
      /no (new |pending )?(notifications?|requests?|cards?)|all caught up/i,
    ),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: /^(Accept|Decline|Cancel)$/ }),
  ).toHaveCount(0)
})

test('shows an error toast when an action fails for a stale request', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Stale Action Card User')
  const user = await sessionUser(context)
  const requester = await createUser(browser, 'Stale Action Requester')
  const followId = await requestFollow(requester.context, user.id)

  await page.goto('/dashboard')
  await expect(
    page.getByRole('heading', { name: 'Notifications' }),
  ).toBeVisible()
  const message = 'Stale Action Requester sent you a follow request.'
  await expect(page.getByText(message)).toBeVisible()

  await deleteFollow(requester.context, followId)
  await clickAction(page, 'Accept')

  await expect(
    toasterList(page).getByText(/could not|failed|error|try again|not found/i),
  ).toBeVisible()

  await requester.context.close()
})
