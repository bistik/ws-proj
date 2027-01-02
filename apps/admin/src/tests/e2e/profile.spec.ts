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

// Reads the signed-in user of a browser context.
async function sessionUser(context: BrowserContext) {
  const res = await context.request.get(`${API_URL}/api/auth/get-session`)
  expect(res.status()).toBe(200)
  const body = (await res.json()) as { user: { id: string } }
  return body.user
}

// Signs up a teacher in a new context and returns the user details.
async function createUser(
  browser: Browser,
  name: string,
): Promise<CreatedUser> {
  const context = await browser.newContext()
  const email = await signUp(context, name, 'teacher')
  const user = await sessionUser(context)
  return { id: user.id, name, email, context }
}

// Creates one accepted follow from requester to addressee and returns its id.
async function acceptFollow(
  requester: BrowserContext,
  addressee: BrowserContext,
  addresseeId: string,
) {
  const createRes = await requester.request.post(`${API_URL}/api/v1/follows`, {
    headers: { Origin: ADMIN_URL },
    data: { addresseeId },
  })
  expect(createRes.status()).toBe(201)
  const follow = (await createRes.json()) as { id: string }
  const acceptRes = await addressee.request.patch(
    `${API_URL}/api/v1/follows/${follow.id}`,
    { headers: { Origin: ADMIN_URL }, data: { accepted: true } },
  )
  expect(acceptRes.status()).toBe(200)
  return follow.id
}

// Creates one pending follow request from requester to addressee.
async function requestFollow(requester: BrowserContext, addresseeId: string) {
  const res = await requester.request.post(`${API_URL}/api/v1/follows`, {
    headers: { Origin: ADMIN_URL },
    data: { addresseeId },
  })
  expect(res.status()).toBe(201)
}

// Deletes one follow through the API with the session of the context.
async function deleteFollow(context: BrowserContext, followId: string) {
  const res = await context.request.delete(
    `${API_URL}/api/v1/follows/${followId}`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(204)
}

// The profile section with the given heading.
function followSection(page: Page, title: 'Followers' | 'Following') {
  return page.locator('section').filter({
    has: page.getByRole('heading', { name: title, exact: true }),
  })
}

// Clicks the first Unfollow button in the given profile section.
async function clickUnfollow(page: Page, title: 'Followers' | 'Following') {
  const button = followSection(page, title)
    .getByRole('button', { name: /unfollow/i })
    .first()
  await expect(button).toBeVisible()
  await waitForHydration(page, button)
  await button.click()
}

test('shows Profile in the user dropdown and opens /profile', async ({
  context,
  page,
}) => {
  await signUp(context, 'Profile Menu User')

  await page.goto('/dashboard')
  const trigger = page.getByRole('banner').getByRole('button')
  await waitForHydration(page, trigger)
  await trigger.click()

  const item = page
    .getByRole('menu')
    .getByRole('menuitem', { name: /profile/i })
  await expect(item).toBeVisible()
  await item.click()

  await expect(page).toHaveURL(/\/profile$/)
})

test('navigates to /dashboard from the Admin link in the navbar', async ({
  context,
  page,
}) => {
  await signUp(context, 'Profile Admin Link User')

  await page.goto('/tracks')
  const link = page
    .getByRole('banner')
    .getByRole('link', { name: 'Admin', exact: true })
  await expect(link).toBeVisible()
  await link.click()

  await expect(page).toHaveURL(/\/dashboard$/)
})

test('shows accepted followers and following on /profile', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Profile Follows User')
  const user = await sessionUser(context)
  const firstPeer = await createUser(browser, 'Profile Follows Peer One')
  const secondPeer = await createUser(browser, 'Profile Follows Peer Two')
  const pendingPeer = await createUser(browser, 'Profile Follows Pending')

  await acceptFollow(context, firstPeer.context, firstPeer.id)
  await acceptFollow(secondPeer.context, context, user.id)
  await requestFollow(pendingPeer.context, user.id)

  await page.goto('/profile')

  const followers = followSection(page, 'Followers')
  const following = followSection(page, 'Following')
  await expect(followers).toBeVisible()
  await expect(following).toBeVisible()
  for (const peer of [firstPeer, secondPeer]) {
    await expect(followers.getByText(peer.name)).toBeVisible()
    await expect(following.getByText(peer.name)).toBeVisible()
  }
  await expect(page.getByText(pendingPeer.name)).toHaveCount(0)

  for (const peer of [firstPeer, secondPeer, pendingPeer]) {
    await peer.context.close()
  }
})

test('shows empty states when the user has no accepted follows', async ({
  context,
  page,
}) => {
  await signUp(context, 'Profile Empty User')

  await page.goto('/profile')

  await expect(
    page.getByRole('heading', { name: 'Followers', exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Following', exact: true }),
  ).toBeVisible()
  await expect(page.getByText(/no followers/i)).toBeVisible()
  await expect(page.getByText(/no following/i)).toBeVisible()
})

test('calls DELETE /api/v1/follows/{id} and refreshes both lists on unfollow', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Profile Unfollow User')
  const user = await sessionUser(context)
  const peer = await createUser(browser, 'Profile Unfollow Peer')
  const followId = await acceptFollow(peer.context, context, user.id)

  await page.goto('/profile')
  const followers = followSection(page, 'Followers')
  const following = followSection(page, 'Following')
  await expect(followers.getByText(peer.name)).toBeVisible()
  await expect(following.getByText(peer.name)).toBeVisible()

  await clickUnfollow(page, 'Following')

  await expect(followers.getByText(peer.name)).toHaveCount(0)
  await expect(following.getByText(peer.name)).toHaveCount(0)
  const res = await context.request.get(
    `${API_URL}/api/v1/follows?view=accepted&limit=100`,
  )
  expect(res.status()).toBe(200)
  const body = (await res.json()) as { follows: { id: string }[] }
  expect(body.follows.map((row) => row.id)).not.toContain(followId)

  await peer.context.close()
})

test('shows an error toast when the follow is stale', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, 'Profile Stale User')
  const user = await sessionUser(context)
  const peer = await createUser(browser, 'Profile Stale Peer')
  const followId = await acceptFollow(peer.context, context, user.id)

  await page.goto('/profile')
  const button = followSection(page, 'Following')
    .getByRole('button', { name: /unfollow/i })
    .first()
  await expect(button).toBeVisible()
  await waitForHydration(page, button)
  await deleteFollow(context, followId)

  await button.click()

  await expect(
    toasterList(page).getByText(/could not|failed|error|try again|not found/i),
  ).toBeVisible()

  await peer.context.close()
})

test('sets the page title to Icecreambat Admin - Profile', async ({
  context,
  page,
}) => {
  await signUp(context, 'Profile Title User')

  await page.goto('/profile')

  await expect(page).toHaveTitle('Icecreambat Admin - Profile')
})
