import { expect } from '@playwright/test'
import type { BrowserContext } from '@playwright/test'

import { ADMIN_URL, API_URL } from './urls'

// Signs up through the API. The context stores the session cookie.
// Returns the email so a test can assert on the user identity.
export async function signUp(context: BrowserContext, name: string) {
  // Unique per run. Keeps the test independent of stored users.
  const email = `e2e-${crypto.randomUUID()}@example.com`
  const res = await context.request.post(`${API_URL}/api/auth/sign-up/email`, {
    headers: { Origin: ADMIN_URL },
    data: { name, email, password: 'password123' },
  })
  expect(res.status()).toBe(200)
  return email
}
