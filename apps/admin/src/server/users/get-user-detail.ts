import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

// One user detail from the admin API.
export type UserDetail = {
  id: string
  name: string
  email: string
  role: string
}

// Not-found covers an unknown user. Error covers every other failure.
export type UserDetailResult =
  | { status: 'ok'; user: UserDetail }
  | { status: 'not-found' }
  | { status: 'error' }

// Server only. Fetches one user detail and forwards the cookie header.
export const getUserDetail = createServerFn({ method: 'GET' })
  .validator((input: { userId: string }) => input)
  .handler(async ({ data }): Promise<UserDetailResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/users/${encodeURIComponent(data.userId)}`,
        { headers: cookie ? { cookie } : {} },
      )
    } catch (error) {
      console.error('get user detail failed: the API request threw', error)
      return { status: 'error' }
    }
    if (res.status === 404) {
      return { status: 'not-found' }
    }
    if (!res.ok) {
      console.error(
        `get user detail failed: the API answered ${res.status} ${res.statusText}`,
      )
      return { status: 'error' }
    }
    let user: UserDetail
    try {
      user = (await res.json()) as UserDetail
    } catch (error) {
      console.error('get user detail failed: not JSON', error)
      return { status: 'error' }
    }
    return { status: 'ok', user }
  })
