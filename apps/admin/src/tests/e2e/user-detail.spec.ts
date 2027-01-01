import { expect, test } from '@playwright/test'
import type { Browser, BrowserContext, Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { ADMIN_URL, API_URL } from '../urls'

type CreatedUser = {
  id: string
  name: string
  email: string
  role: 'user' | 'teacher' | 'admin'
  context: BrowserContext
}

// Signs up a user in a new context and finds its id through the admin
// user list. The caller closes the context.
async function createUser(
  browser: Browser,
  adminContext: BrowserContext,
  name: string,
  role: 'user' | 'teacher' | 'admin' = 'teacher',
): Promise<CreatedUser> {
  const context = await browser.newContext()
  const email = await signUp(context, name, role)
  const res = await adminContext.request.get(
    `${API_URL}/api/v1/users?search=${encodeURIComponent(email)}&searchField=email`,
    { headers: { Origin: ADMIN_URL } },
  )
  expect(res.status()).toBe(200)
  const data = (await res.json()) as {
    users: { id: string; name: string; email: string }[]
  }
  const user = data.users.find((row) => row.email === email)
  if (user === undefined) {
    await context.close()
    throw new Error(`the created user ${email} is not in the user list`)
  }
  return { id: user.id, name, email, role, context }
}

// Creates one accepted follow from requester to addressee through the API.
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
}

// Creates one pending follow request from requester to addressee.
async function requestFollow(
  requester: BrowserContext,
  addresseeId: string,
) {
  const res = await requester.request.post(`${API_URL}/api/v1/follows`, {
    headers: { Origin: ADMIN_URL },
    data: { addresseeId },
  })
  expect(res.status()).toBe(201)
}

// Creates one track owned by the context through the API.
async function createTrack(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/tracks`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; title: string }
}

// Makes one track an accepted current track of the context owner.
async function assignTrackToSelf(context: BrowserContext, trackId: string) {
  const res = await context.request.post(
    `${API_URL}/api/v1/tracks/assignments`,
    { headers: { Origin: ADMIN_URL }, data: { trackId } },
  )
  expect(res.status()).toBe(201)
}

// The table row of one track on the user detail page.
function trackRow(page: Page, title: string) {
  return page.getByRole('table').locator('tbody tr').filter({ hasText: title })
}

test('links a Users page row to the user detail page', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, '!! User Detail Link Admin', 'admin')
  const target = await createUser(
    browser,
    context,
    '!! User Detail Link Target',
    'teacher',
  )

  await page.goto(
    `/users?search=${encodeURIComponent(target.email)}&searchField=email`,
  )
  const row = page
    .getByRole('table')
    .getByRole('row')
    .filter({ hasText: target.email })
  const link = row.getByRole('link', { name: target.name })
  await expect(link).toHaveAttribute('href', `/users/${target.id}`)

  await link.click()
  await expect(page).toHaveURL(new RegExp(`/users/${target.id}$`))
  await expect(
    page.getByRole('heading', { name: target.name }),
  ).toBeVisible()
  await target.context.close()
})

test('shows name, email, and role on the user detail page', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, '!! User Detail Info Admin', 'admin')
  const target = await createUser(
    browser,
    context,
    '!! User Detail Info Teacher',
    'teacher',
  )

  await page.goto(`/users/${target.id}`)

  await expect(
    page.getByRole('heading', { name: target.name }),
  ).toBeVisible()
  await expect(page.getByText(target.email).first()).toBeVisible()
  await expect(page.getByText('teacher', { exact: true }).first()).toBeVisible()
  await target.context.close()
})

test('shows accepted peers in the Followers and Following sections', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, '!! User Detail Follows Admin', 'admin')
  const target = await createUser(
    browser,
    context,
    '!! User Detail Follows Target',
    'teacher',
  )
  const firstPeer = await createUser(
    browser,
    context,
    '!! User Detail Peer One',
    'teacher',
  )
  const secondPeer = await createUser(
    browser,
    context,
    '!! User Detail Peer Two',
    'teacher',
  )
  const pendingPeer = await createUser(
    browser,
    context,
    '!! User Detail Peer Pending',
    'teacher',
  )

  await acceptFollow(target.context, firstPeer.context, firstPeer.id)
  await acceptFollow(secondPeer.context, target.context, target.id)
  await requestFollow(pendingPeer.context, target.id)

  await page.goto(`/users/${target.id}`)

  await expect(
    page.getByRole('heading', { name: 'Followers' }),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Following' }),
  ).toBeVisible()
  for (const peer of [firstPeer, secondPeer]) {
    await expect(page.getByRole('link', { name: peer.name })).toHaveCount(2)
  }
  await expect(page.getByText(pendingPeer.name)).toHaveCount(0)

  for (const peer of [firstPeer, secondPeer, pendingPeer]) {
    await peer.context.close()
  }
  await target.context.close()
})

test('opens a peer detail page from a follows link', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, '!! User Detail Peer Link Admin', 'admin')
  const target = await createUser(
    browser,
    context,
    '!! User Detail Peer Link Target',
    'teacher',
  )
  const peer = await createUser(
    browser,
    context,
    '!! User Detail Peer Link Peer',
    'teacher',
  )
  await acceptFollow(target.context, peer.context, peer.id)

  await page.goto(`/users/${target.id}`)

  const link = page.getByRole('link', { name: peer.name }).first()
  await expect(link).toHaveAttribute('href', `/users/${peer.id}`)
  await link.click()

  await expect(page).toHaveURL(new RegExp(`/users/${peer.id}$`))
  await expect(page.getByRole('heading', { name: peer.name })).toBeVisible()

  await peer.context.close()
  await target.context.close()
})

test('shows accepted tracks and highlights the current track', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, '!! User Detail Tracks Admin', 'admin')
  const target = await createUser(
    browser,
    context,
    '!! User Detail Tracks Target',
    'teacher',
  )
  const first = await createTrack(target.context, '!! Detail Track First')
  await assignTrackToSelf(target.context, first.id)
  const second = await createTrack(target.context, '!! Detail Track Second')
  await assignTrackToSelf(target.context, second.id)

  await page.goto(`/users/${target.id}`)

  await expect(
    page.getByRole('heading', { name: 'Tracks', exact: true }),
  ).toBeVisible()
  await expect(trackRow(page, first.title)).toBeVisible()
  await expect(
    trackRow(page, first.title).getByRole('cell', {
      name: 'Not current',
      exact: true,
    }),
  ).toBeVisible()
  await expect(
    trackRow(page, second.title).getByRole('cell', {
      name: 'Current',
      exact: true,
    }),
  ).toBeVisible()

  await target.context.close()
})

test('shows empty states when the user has no follows or tracks', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, '!! User Detail Empty Admin', 'admin')
  const target = await createUser(
    browser,
    context,
    '!! User Detail Empty Target',
    'teacher',
  )

  await page.goto(`/users/${target.id}`)

  await expect(
    page.getByRole('heading', { name: 'Followers' }),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Following' }),
  ).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Tracks' })).toBeVisible()
  await expect(page.getByText(/no followers/i)).toBeVisible()
  await expect(page.getByText(/no following/i)).toBeVisible()
  await expect(page.getByText(/no tracks/i)).toBeVisible()

  await target.context.close()
})

test('shows a not-found state for an unknown user', async ({
  context,
  page,
}) => {
  await signUp(context, '!! User Detail Unknown Admin', 'admin')
  const userId = crypto.randomUUID()

  await page.goto(`/users/${userId}`)

  await expect(
    page.getByRole('heading', { name: 'User not found' }),
  ).toBeVisible()
})
