import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'
import { parseJsonBody } from '@/lib/parse-json-body'

import type { Badge } from './list-badges'

// The outcome of one update attempt. Message holds the API error
// text for a 400, so the form shows the cause. Null means the
// generic retry wording.
export type UpdateBadgeResult =
  | { status: 'ok'; badge: Badge }
  | { status: 'not-found' }
  | { status: 'error'; message: string | null }

// Server only. Forwards the incoming cookie header and the multipart
// body to the API and updates one badge. The form body carries the
// badge id under badgeId; this handler removes it before the forward.
export const updateBadge = createServerFn({ method: 'POST' })
  .validator((input: FormData) => input)
  .handler(async ({ data }): Promise<UpdateBadgeResult> => {
    const badgeId = data.get('badgeId')
    if (typeof badgeId !== 'string' || badgeId.length === 0) {
      return { status: 'error', message: null }
    }
    data.delete('badgeId')
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/badges/${encodeURIComponent(badgeId)}`,
        {
          method: 'PATCH',
          headers: cookie ? { cookie } : {},
          body: data,
        },
      )
    } catch (error) {
      console.error('update badge failed: the API request threw', error)
      return { status: 'error', message: null }
    }
    if (res.status === 404) {
      return { status: 'not-found' }
    }
    if (!res.ok) {
      console.error(
        `update badge failed: the API answered ${res.status} ${res.statusText}`,
      )
      const body = await parseJsonBody<{ error?: unknown }>(res, 'update badge')
      const message =
        res.status === 400 && typeof body?.error === 'string'
          ? body.error
          : null
      return { status: 'error', message }
    }
    const badge = await parseJsonBody<Badge>(res, 'update badge')
    return badge ? { status: 'ok', badge } : { status: 'error', message: null }
  })
