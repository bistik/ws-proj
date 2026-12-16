import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

// One unit of a track in the API response.
export type TrackUnit = {
  id: string
  title: string
  trackPosition: number
}

// The units of one track, ordered by trackPosition.
export type ListTrackUnitsResult = {
  units: TrackUnit[]
}

// Server only. Lists the units of one track through the API. Forwards
// the incoming cookie header to the API. Null on an API error, so the
// page can show its own message.
export const listTrackUnits = createServerFn({ method: 'GET' })
  .validator((input: { trackId: string }) => input)
  .handler(async ({ data }): Promise<ListTrackUnitsResult | null> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/tracks/${encodeURIComponent(data.trackId)}/units`,
        { headers: cookie ? { cookie } : {} },
      )
    } catch (error) {
      console.error('list track units failed: the API request threw', error)
      return null
    }
    if (!res.ok) {
      console.error(
        `list track units failed: the API answered ${res.status} ${res.statusText}`,
      )
      return null
    }
    try {
      return (await res.json()) as ListTrackUnitsResult
    } catch (error) {
      console.error('list track units failed: not JSON', error)
      return null
    }
  })
