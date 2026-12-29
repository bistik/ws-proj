import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { adminClient } from 'better-auth/client/plugins'
import { createAuthClient } from 'better-auth/react'
import { ac, roles } from '@ws-proj/auth-permissions'

// One place for the API base URL. VITE_API_URL overrides the default.
export const API_URL =
  import.meta.env.VITE_API_URL ??
  (import.meta.env.DEV
    ? 'http://localhost:8787'
    : 'https://api.icecreambat.com')

// The API serves Better Auth under /api/auth. The browser calls it
// cross-origin with credentials. The API allows the admin origin
// through CORS, so the client branch below can read the session.
export const authClient = createAuthClient({
  baseURL: `${API_URL}/api/auth`,
  plugins: [adminClient({ ac, roles })],
})

export type Session = typeof authClient.$Infer.Session

// Roles that can open the admin app. The API stays the security
// boundary for each action.
export function isAllowedRole(role: string | null | undefined) {
  return role === 'teacher' || role === 'admin'
}

// Only admin users can read or change badges.
export function isAdminRole(role: string | null | undefined) {
  return role === 'admin'
}

// Server only. Forwards the incoming cookie header to the API.
const fetchSession = createServerFn({ method: 'GET' }).handler(async () => {
  const cookie = getRequest().headers.get('cookie')
  const res = await fetch(`${API_URL}/api/auth/get-session`, {
    headers: cookie ? { cookie } : {},
  })
  if (!res.ok) {
    return null
  }
  return (await res.json()) as Session | null
})

// Server only. Revokes the session cookie through the API. Sends the
// app origin for the CSRF check. A failed call logs and does not stop
// the logout, so the session may stay valid until it expires.
export const signOut = createServerFn({ method: 'POST' }).handler(async () => {
  const request = getRequest()
  const cookie = request.headers.get('cookie')
  try {
    const res = await fetch(`${API_URL}/api/auth/sign-out`, {
      method: 'POST',
      headers: {
        origin: new URL(request.url).origin,
        ...(cookie ? { cookie } : {}),
      },
    })
    if (!res.ok) {
      console.error(
        `sign-out failed: the API answered ${res.status} ${res.statusText}`,
      )
    }
  } catch (error) {
    console.error('sign-out failed: the API request threw', error)
  }
})

// Reads the session on the server and on the client. The server
// forwards the request cookie; the client sends its own. In
// production the API sets the cookie for the shared domain.
export async function getSession(): Promise<Session | null> {
  if (import.meta.env.SSR) {
    return fetchSession()
  }
  const { data } = await authClient.getSession()
  return data
}
