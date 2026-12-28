import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

// One track in a JSON response of the API.
export type Track = {
  id: string
  title: string
  userId: string
  isPrimary: boolean
  createdAt: string
  updatedAt: string
}

// One row of the list, with the unit count and owner fields of the track.
export type TrackWithUnits = Track & {
  unitCount: number
  ownerName: string
  ownerEmail: string
}

export type ListTracksInput = {
  page: number
  limit: number
  order: 'asc' | 'desc'
  userId?: string
}

export type ListTracksResult = {
  tracks: TrackWithUnits[]
  page: number
  limit: number
  total: number
}

// Server only. Forwards the incoming cookie header to the API. The
// API filters by owner and hides soft-deleted tracks. Null on an API
// error, so the page can show an empty table.
export const listTracks = createServerFn({ method: 'GET' })
  .validator((input: ListTracksInput) => input)
  .handler(async ({ data }) => {
    const query = new URLSearchParams({
      page: String(data.page),
      limit: String(data.limit),
      order: data.order,
    })
    if (data.userId !== undefined) {
      query.set('userId', data.userId)
    }
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(`${API_URL}/api/v1/tracks?${query}`, {
        headers: cookie ? { cookie } : {},
      })
    } catch (error) {
      console.error('list tracks failed: the API request threw', error)
      return null
    }
    if (!res.ok) {
      console.error(
        `list tracks failed: the API answered ${res.status} ${res.statusText}`,
      )
      return null
    }
    return (await res.json()) as ListTracksResult
  })
