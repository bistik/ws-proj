import { expect } from '@playwright/test'
import type { BrowserContext } from '@playwright/test'

import { TURNSTILE_TEST_TOKEN } from './captcha'
import { ADMIN_URL, API_URL } from './urls'

// Signs up through the API and gives the user the requested role.
// The default teacher owns its rows and can author content. The context
// stores the session cookie. Returns the email for identity checks.
export async function signUp(
  context: BrowserContext,
  name: string,
  role: 'user' | 'teacher' | 'admin' = 'teacher',
) {
  // Unique per run. Keeps the test independent of stored users.
  const email = `e2e-${crypto.randomUUID()}@example.com`
  const res = await context.request.post(`${API_URL}/api/auth/sign-up/email`, {
    headers: {
      Origin: ADMIN_URL,
      'x-captcha-response': TURNSTILE_TEST_TOKEN,
    },
    data: { name, email, password: 'password123' },
  })
  expect(res.status()).toBe(200)
  const body = (await res.json()) as { user: { id: string } }
  const verifyRes = await context.request.post(
    `${API_URL}/api/dev/verify-user`,
    {
      headers: { Origin: ADMIN_URL },
      data: { userId: body.user.id },
    },
  )
  expect(verifyRes.status()).toBe(204)
  if (role !== 'user') {
    const roleRes = await context.request.post(
      `${API_URL}/api/dev/set-user-role`,
      {
        headers: { Origin: ADMIN_URL },
        data: { userId: body.user.id, role },
      },
    )
    expect(roleRes.status()).toBe(204)
  }
  return email
}
