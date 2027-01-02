import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'
import { parseJsonBody } from '@/lib/parse-json-body'

import type { TrackShareActionResult } from './accept-track-share'

// Server only. Cancels one outgoing track share through the API.
export const cancelTrackShare = createServerFn({ method: 'POST' })
  .validator((input: { trackId: string; assignmentId: string }) => input)
  .handler(async ({ data }): Promise<TrackShareActionResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/tracks/${encodeURIComponent(data.trackId)}/assignments/${encodeURIComponent(data.assignmentId)}`,
        {
          method: 'DELETE',
          headers: cookie ? { cookie } : {},
        },
      )
    } catch (error) {
      console.error('cancel track share failed: the API request threw', error)
      return { status: 'error', message: null }
    }
    if (res.ok) {
      return { status: 'ok' }
    }
    console.error(
      `cancel track share failed: the API answered ${res.status} ${res.statusText}`,
    )
    const body = await parseJsonBody<{ error?: unknown }>(
      res,
      'cancel track share',
    )
    const message = typeof body?.error === 'string' ? body.error : null
    return { status: 'error', message }
  })
