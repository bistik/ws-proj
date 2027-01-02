import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'
import { parseJsonBody } from '@/lib/parse-json-body'

export type TrackShareActionResult =
  | { status: 'ok' }
  | { status: 'error'; message: string | null }

// Server only. Accepts one pending track share through the API.
export const acceptTrackShare = createServerFn({ method: 'POST' })
  .validator((input: { assignmentId: string }) => input)
  .handler(async ({ data }): Promise<TrackShareActionResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/tracks/assignments/${encodeURIComponent(data.assignmentId)}`,
        {
          method: 'PATCH',
          headers: {
            'content-type': 'application/json',
            ...(cookie ? { cookie } : {}),
          },
          body: JSON.stringify({ status: 'accepted' }),
        },
      )
    } catch (error) {
      console.error('accept track share failed: the API request threw', error)
      return { status: 'error', message: null }
    }
    if (res.ok) {
      return { status: 'ok' }
    }
    console.error(
      `accept track share failed: the API answered ${res.status} ${res.statusText}`,
    )
    const body = await parseJsonBody<{ error?: unknown }>(
      res,
      'accept track share',
    )
    const message = typeof body?.error === 'string' ? body.error : null
    return { status: 'error', message }
  })
