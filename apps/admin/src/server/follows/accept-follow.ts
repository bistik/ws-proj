import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'
import { parseJsonBody } from '@/lib/parse-json-body'

export type AcceptFollowResult =
  { status: 'ok' } | { status: 'error'; message: string | null }

// Server only. Accepts one pending follow request through the API.
export const acceptFollow = createServerFn({ method: 'POST' })
  .validator((input: { followId: string }) => input)
  .handler(async ({ data }): Promise<AcceptFollowResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/follows/${encodeURIComponent(data.followId)}`,
        {
          method: 'PATCH',
          headers: {
            'content-type': 'application/json',
            ...(cookie ? { cookie } : {}),
          },
          body: JSON.stringify({ accepted: true }),
        },
      )
    } catch (error) {
      console.error('accept follow failed: the API request threw', error)
      return { status: 'error', message: null }
    }
    if (res.ok) {
      return { status: 'ok' }
    }
    console.error(
      `accept follow failed: the API answered ${res.status} ${res.statusText}`,
    )
    const body = await parseJsonBody<{ error?: unknown }>(res, 'accept follow')
    const message = typeof body?.error === 'string' ? body.error : null
    return { status: 'error', message }
  })
