import { expect, test } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'

import { TURNSTILE_TEST_TOKEN } from '../captcha'
import { waitForHydration } from '../hydration'
import { signUp } from '../sign-up'
import { ADMIN_URL, API_URL } from '../urls'

type Role = 'user' | 'teacher' | 'admin'

type TestUser = {
  name: string
  email: string
  role: Role
}

// Creates one user through the API without touching the browser session.
async function createUser(
  request: APIRequestContext,
  name: string,
  role: Role = 'user',
  email = `e2e-${crypto.randomUUID()}@example.com`,
): Promise<TestUser> {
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
  if (role !== 'user') {
    const roleRes = await request.post(`${API_URL}/api/dev/set-user-role`, {
      headers: { Origin: ADMIN_URL },
      data: { userId: body.user.id, role },
    })
    expect(roleRes.status()).toBe(204)
  }
  return { name, email, role }
}

// The dev server encodes the server function file and export in base64url.
function isListUsersRequest(url: string) {
  const pathname = new URL(url).pathname
  const id = pathname.slice(pathname.lastIndexOf('/') + 1)
  const decoded = Buffer.from(id, 'base64url').toString('utf8')
  return (
    decoded.includes('listUsers') ||
    decoded.includes('/users/') ||
    decoded.includes('list-users')
  )
}

// The table row that contains one user email.
function userRow(page: Page, email: string) {
  return page.getByRole('table').getByRole('row').filter({ hasText: email })
}

// Selects one role in a user row, saves it, and waits for the list refresh.
async function saveUserRole(page: Page, email: string, role: Role) {
  const row = userRow(page, email)
  const select = row.getByRole('combobox')
  await expect(select).toBeVisible()
  await select.selectOption(role)
  const refresh = page.waitForRequest(
    (request) =>
      request.method() === 'GET' && isListUsersRequest(request.url()),
  )
  await row.getByRole('button', { name: /^save/i }).click()
  await refresh
}

// Waits for a redirect away from the path or a forbidden state there.
async function expectLeftPathOrForbidden(page: Page, path: string) {
  await expect
    .poll(async () => {
      if (new URL(page.url()).pathname !== path) {
        return true
      }
      return page
        .getByText(/forbidden|access denied|not allowed|no access/i)
        .first()
        .isVisible()
        .catch(() => false)
    })
    .toBe(true)
}

test('lists users with their name, email, and role', async ({
  context,
  page,
  request,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8)
  const adminName = `!! Users Role ${suffix} Admin`
  const adminEmail = await signUp(context, adminName, 'admin')
  const teacher = await createUser(
    request,
    `!! Users Role ${suffix} Teacher`,
    'teacher',
  )
  const learner = await createUser(
    request,
    `!! Users Role ${suffix} Learner`,
    'user',
  )
  const users: TestUser[] = [
    { name: adminName, email: adminEmail, role: 'admin' },
    teacher,
    learner,
  ]

  await page.goto('/dashboard')
  const link = page
    .getByRole('banner')
    .getByRole('link', { name: 'Users', exact: true })
  await expect(link).toBeVisible()
  await waitForHydration(page, link)
  await link.click()

  await expect(page).toHaveURL(/\/users$/)
  const table = page.getByRole('table')
  await expect(table).toBeVisible()
  await expect(table.getByRole('columnheader', { name: /name/i })).toBeVisible()
  await expect(
    table.getByRole('columnheader', { name: /email/i }),
  ).toBeVisible()
  await expect(table.getByRole('columnheader', { name: /role/i })).toBeVisible()

  for (const user of users) {
    const row = userRow(page, user.email)
    await expect(row).toBeVisible()
    await expect(row).toContainText(user.name)
    await expect(
      row.getByRole('cell', { name: new RegExp(`^${user.role}$`, 'i') }),
    ).toBeVisible()
  }
})

test('shows an empty state when no users match the search', async ({
  context,
  page,
}) => {
  await signUp(context, '!! Users Empty Admin', 'admin')
  const search = `no-match-${crypto.randomUUID()}`

  await page.goto(
    `/users?search=${encodeURIComponent(search)}&searchField=name`,
  )

  await expect(page.getByText(/no users/i)).toBeVisible()
})

test('shows an error state when the user list request fails', async ({
  context,
  page,
}) => {
  await signUp(context, '!! Users Error Admin', 'admin')
  await page.goto('/dashboard')
  await page.route('**/_serverFn/**', async (route) => {
    const request = route.request()
    if (request.method() === 'GET' && isListUsersRequest(request.url())) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ result: null }),
      })
      return
    }
    await route.continue()
  })

  const link = page
    .getByRole('banner')
    .getByRole('link', { name: 'Users', exact: true })
  await expect(link).toBeVisible()
  await waitForHydration(page, link)
  await link.click()

  await expect(
    page.getByText(/could not load|failed|error/i).first(),
  ).toBeVisible()
})

test('filters the list by name and by email', async ({
  context,
  page,
  request,
}) => {
  await signUp(context, '!! Users Search Admin', 'admin')
  const suffix = crypto.randomUUID().slice(0, 8)
  const nameToken = `nametoken${suffix}`
  const emailToken = `emailtoken${suffix}`
  const byName = await createUser(
    request,
    `!! Users Search ${nameToken}`,
    'user',
    `name-${suffix}@example.com`,
  )
  const byEmail = await createUser(
    request,
    '!! Users Search Email User',
    'teacher',
    `${emailToken}@example.com`,
  )

  await page.goto(
    `/users?search=${encodeURIComponent(nameToken)}&searchField=name`,
  )
  await expect(userRow(page, byName.email)).toBeVisible()
  await expect(page.getByText(byEmail.email)).toHaveCount(0)

  await page.goto(
    `/users?search=${encodeURIComponent(emailToken)}&searchField=email`,
  )
  await expect(userRow(page, byEmail.email)).toBeVisible()
  await expect(page.getByText(byName.email)).toHaveCount(0)
})

test('shows the requested page of users', async ({
  context,
  page,
  request,
}) => {
  await signUp(context, '!! Users Page Admin', 'admin')
  const prefix = `!! Users Page ${crypto.randomUUID().slice(0, 8)}`
  const first = await createUser(request, `${prefix} A`)
  const second = await createUser(request, `${prefix} B`)
  const third = await createUser(request, `${prefix} C`)

  await page.goto(
    `/users?search=${encodeURIComponent(prefix)}&searchField=name&page=2&limit=2`,
  )

  await expect(userRow(page, third.email)).toBeVisible()
  await expect(page.getByText(first.email)).toHaveCount(0)
  await expect(page.getByText(second.email)).toHaveCount(0)
  await expect(page.getByText(/page 2 of 2/i)).toBeVisible()
})

test('hides the Users link and blocks the page for a non-admin', async ({
  context,
  page,
}) => {
  await signUp(context, '!! Users Guard Teacher', 'teacher')

  await page.goto('/dashboard')
  const navbar = page.getByRole('banner')
  await expect(
    navbar.getByRole('link', { name: 'Users', exact: true }),
  ).toHaveCount(0)

  await page.goto('/users')
  await expectLeftPathOrForbidden(page, '/users')
})

test('changes a user role and shows the new role in the Users list', async ({
  context,
  page,
  request,
}) => {
  await signUp(context, '!! Users Role Change Admin', 'admin')
  const target = await createUser(
    request,
    '!! Users Role Change Target',
    'user',
  )

  await page.goto(
    `/users?search=${encodeURIComponent(target.email)}&searchField=email`,
  )
  const select = userRow(page, target.email).getByRole('combobox')
  await expect(select).toBeVisible()
  const values = await select
    .locator('option')
    .evaluateAll((options) =>
      options.map((option) => (option as HTMLOptionElement).value),
    )
  expect(values).toEqual(expect.arrayContaining(['user', 'teacher', 'admin']))
  await expect(select).toHaveValue('user')

  await saveUserRole(page, target.email, 'teacher')

  await expect(userRow(page, target.email).getByRole('combobox')).toHaveValue(
    'teacher',
  )
  await page.reload()
  await expect(userRow(page, target.email).getByRole('combobox')).toHaveValue(
    'teacher',
  )
})

test('lets a user with a changed role open the admin app', async ({
  browser,
  context,
  page,
}) => {
  await signUp(context, '!! Users Role Access Admin', 'admin')
  const target = await browser.newContext()
  const targetEmail = await signUp(
    target,
    '!! Users Role Access Target',
    'user',
  )

  await page.goto(
    `/users?search=${encodeURIComponent(targetEmail)}&searchField=email`,
  )
  await expect(userRow(page, targetEmail).getByRole('combobox')).toBeVisible()
  await saveUserRole(page, targetEmail, 'teacher')

  const targetPage = await target.newPage()
  await targetPage.goto(`${ADMIN_URL}/dashboard`)
  await expect(
    targetPage.getByRole('heading', { name: /welcome back/i }),
  ).toBeVisible()
  await target.close()
})

test("hides the role control on the signed-in admin's own row", async ({
  context,
  page,
  request,
}) => {
  const suffix = crypto.randomUUID().slice(0, 8)
  const adminEmail = await signUp(
    context,
    `!! Users Own Role ${suffix} Admin`,
    'admin',
  )
  const target = await createUser(
    request,
    `!! Users Own Role ${suffix} Target`,
    'user',
  )

  await page.goto(
    `/users?search=${encodeURIComponent(suffix)}&searchField=name`,
  )
  await expect(userRow(page, target.email).getByRole('combobox')).toBeVisible()
  const ownRow = userRow(page, adminEmail)
  await expect(ownRow).toBeVisible()
  await expect(ownRow.getByRole('combobox')).toHaveCount(0)
  await expect(ownRow.getByRole('button', { name: /^save/i })).toHaveCount(0)
})

test('shows an error when a role change fails', async ({
  context,
  page,
  request,
}) => {
  await signUp(context, '!! Users Role Error Admin', 'admin')
  const target = await createUser(request, '!! Users Role Error Target', 'user')

  await page.route('**/api/auth/admin/set-role*', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue()
      return
    }
    await route.fulfill({
      status: 500,
      headers: {
        'content-type': 'application/json',
        'access-control-allow-origin': ADMIN_URL,
        'access-control-allow-credentials': 'true',
      },
      body: JSON.stringify({ message: 'Could not change role' }),
    })
  })

  await page.goto(
    `/users?search=${encodeURIComponent(target.email)}&searchField=email`,
  )
  const row = userRow(page, target.email)
  const select = row.getByRole('combobox')
  await expect(select).toBeVisible()
  await select.selectOption('teacher')
  await row.getByRole('button', { name: /^save/i }).click()

  await expect(page.getByText(/could not|failed|error/i).first()).toBeVisible()
})
