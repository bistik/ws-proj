import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

// One accepted follow peer of a user.
export type FollowPeer = {
  id: string
  name: string
  email: string
}

export type ListUserFollowsResult =
  | { status: 'ok'; follows: FollowPeer[] }
  | { status: 'not-found' }
  | { status: 'error' }

// Server only. Lists the accepted follows of one user. Forwards the
// incoming cookie header to the API.
export const listUserFollows = createServerFn({ method: 'GET' })
  .validator((input: { userId: string }) => input)
  .handler(async ({ data }): Promise<ListUserFollowsResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/users/${encodeURIComponent(data.userId)}/follows`,
        { headers: cookie ? { cookie } : {} },
      )
    } catch (error) {
      console.error('list user follows failed: the API request threw', error)
      return { status: 'error' }
    }
    if (res.status === 404) {
      return { status: 'not-found' }
    }
    if (!res.ok) {
      console.error(
        `list user follows failed: the API answered ${res.status} ${res.statusText}`,
      )
      return { status: 'error' }
    }
    let body: { follows: FollowPeer[] }
    try {
      body = (await res.json()) as { follows: FollowPeer[] }
    } catch (error) {
      console.error('list user follows failed: not JSON', error)
      return { status: 'error' }
    }
    return { status: 'ok', follows: body.follows }
  })
