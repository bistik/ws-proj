import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'
import { parseJsonBody } from '@/lib/parse-json-body'

// The outcome of one delete attempt. On failure, message holds the API
// error text when the body carries one, such as the in-use error.
export type DeleteBadgeResult =
  | { status: 'ok' }
  | { status: 'error'; message: string | null }

// Server only. Forwards the incoming cookie header to the API and
// soft-deletes one badge.
export const deleteBadge = createServerFn({ method: 'POST' })
  .validator((input: { badgeId: string }) => input)
  .handler(async ({ data }): Promise<DeleteBadgeResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/badges/${encodeURIComponent(data.badgeId)}`,
        { method: 'DELETE', headers: cookie ? { cookie } : {} },
      )
    } catch (error) {
      console.error('delete badge failed: the API request threw', error)
      return { status: 'error', message: null }
    }
    if (res.status === 204) {
      return { status: 'ok' }
    }
    console.error(
      `delete badge failed: the API answered ${res.status} ${res.statusText}`,
    )
    const body = await parseJsonBody<{ error?: unknown }>(res, 'delete badge')
    const message = typeof body?.error === 'string' ? body.error : null
    return { status: 'error', message }
  })
