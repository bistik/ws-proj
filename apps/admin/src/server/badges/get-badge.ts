import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

import type { Badge } from './list-badges'

// The result of one badge fetch. Not-found covers a badge that is
// unknown, soft-deleted, or owned by another user. Error covers
// every other API failure.
export type BadgeResult =
  { status: 'ok'; badge: Badge } | { status: 'not-found' } | { status: 'error' }

// Server only. Fetches one badge of the user. Forwards the incoming
// cookie header to the API.
export const getBadge = createServerFn({ method: 'GET' })
  .validator((input: { badgeId: string }) => input)
  .handler(async ({ data }): Promise<BadgeResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/badges/${encodeURIComponent(data.badgeId)}`,
        { headers: cookie ? { cookie } : {} },
      )
    } catch (error) {
      console.error('get badge failed: the API request threw', error)
      return { status: 'error' }
    }
    if (res.status === 404) {
      return { status: 'not-found' }
    }
    if (!res.ok) {
      console.error(
        `get badge failed: the API answered ${res.status} ${res.statusText}`,
      )
      return { status: 'error' }
    }
    let badge: Badge
    try {
      badge = (await res.json()) as Badge
    } catch (error) {
      console.error('get badge failed: the response body was not JSON', error)
      return { status: 'error' }
    }
    return { status: 'ok', badge }
  })
