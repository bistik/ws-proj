import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

// One assignment row with the user fields from the API.
export type TrackAssignmentWithUser = {
  id: string
  userId: string
  userName: string
  userEmail: string
  trackId: string
  trackTitle: string
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export type ListTrackAssignmentsInput = {
  trackId: string
  page: number
  limit: number
  order: 'asc' | 'desc'
}

export type ListTrackAssignmentsResult = {
  assignments: TrackAssignmentWithUser[]
  page: number
  limit: number
  total: number
}

// Server only. Lists the assignments of one track through the API.
// Forwards the incoming cookie header. Null on an API error, so the
// page can show its own message.
export const listTrackAssignments = createServerFn({ method: 'GET' })
  .validator((input: ListTrackAssignmentsInput) => input)
  .handler(
    async ({ data }): Promise<ListTrackAssignmentsResult | null> => {
      const query = new URLSearchParams({
        page: String(data.page),
        limit: String(data.limit),
        order: data.order,
      })
      const cookie = getRequest().headers.get('cookie')
      let res: Response
      try {
        res = await fetch(
          `${API_URL}/api/v1/tracks/${encodeURIComponent(data.trackId)}/assignments?${query}`,
          { headers: cookie ? { cookie } : {} },
        )
      } catch (error) {
        console.error('list track assignments failed: the API request threw', error)
        return null
      }
      if (!res.ok) {
        console.error(
          `list track assignments failed: the API answered ${res.status} ${res.statusText}`,
        )
        return null
      }
      try {
        return (await res.json()) as ListTrackAssignmentsResult
      } catch (error) {
        console.error('list track assignments failed: not JSON', error)
        return null
      }
    },
  )
