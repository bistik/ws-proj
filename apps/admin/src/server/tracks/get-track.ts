import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

import type { Track } from './list-tracks'

// The result of one track fetch. Not-found covers a track that is
// unknown, soft-deleted, or owned by another user. Error covers
// every other API failure.
export type TrackResult =
  | { status: 'ok'; track: Track }
  | { status: 'not-found' }
  | { status: 'error' }

// Server only. Fetches one track of the user. Forwards the incoming
// cookie header to the API.
export const getTrack = createServerFn({ method: 'GET' })
  .validator((input: { trackId: string }) => input)
  .handler(async ({ data }): Promise<TrackResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/tracks/${encodeURIComponent(data.trackId)}`,
        { headers: cookie ? { cookie } : {} },
      )
    } catch (error) {
      console.error('get track failed: the API request threw', error)
      return { status: 'error' }
    }
    if (res.status === 404) {
      return { status: 'not-found' }
    }
    if (!res.ok) {
      console.error(
        `get track failed: the API answered ${res.status} ${res.statusText}`,
      )
      return { status: 'error' }
    }
    let track: Track
    try {
      track = (await res.json()) as Track
    } catch (error) {
      console.error('get track failed: the response body was not JSON', error)
      return { status: 'error' }
    }
    return { status: 'ok', track }
  })
