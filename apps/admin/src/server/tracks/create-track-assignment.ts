import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

import type { TrackAssignmentWithUser } from './list-track-assignments'

type CreateTrackAssignmentInput = {
  trackId: string
  userId: string
  isActive: boolean
}

// Server only. Forwards the cookie header to the API and assigns a user
// to an owned track. Null on any error, so the page can show a message.
export const createTrackAssignment = createServerFn({ method: 'POST' })
  .validator((input: CreateTrackAssignmentInput) => input)
  .handler(async ({ data }): Promise<TrackAssignmentWithUser | null> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/tracks/${encodeURIComponent(data.trackId)}/assignments`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(cookie ? { cookie } : {}),
          },
          body: JSON.stringify({
            userId: data.userId,
            isActive: data.isActive,
          }),
        },
      )
    } catch (error) {
      console.error('create track assignment failed: request threw', error)
      return null
    }
    if (!res.ok) {
      console.error(
        `create track assignment failed: API answered ${res.status} ${res.statusText}`,
      )
      return null
    }
    try {
      return (await res.json()) as TrackAssignmentWithUser
    } catch (error) {
      console.error('create track assignment failed: not JSON', error)
      return null
    }
  })
