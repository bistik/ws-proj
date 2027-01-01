import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

// One accepted track assignment of a user.
export type UserTrackAssignment = {
  id: string
  trackId: string
  trackTitle: string
  status: 'pending' | 'accepted'
  isActive: boolean
}

export type ListUserTracksResult =
  | { status: 'ok'; assignments: UserTrackAssignment[] }
  | { status: 'not-found' }
  | { status: 'error' }

// Server only. Lists the accepted tracks of one user. Forwards the
// incoming cookie header to the API.
export const listUserTracks = createServerFn({ method: 'GET' })
  .validator((input: { userId: string }) => input)
  .handler(async ({ data }): Promise<ListUserTracksResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/users/${encodeURIComponent(data.userId)}/tracks`,
        { headers: cookie ? { cookie } : {} },
      )
    } catch (error) {
      console.error('list user tracks failed: the API request threw', error)
      return { status: 'error' }
    }
    if (res.status === 404) {
      return { status: 'not-found' }
    }
    if (!res.ok) {
      console.error(
        `list user tracks failed: the API answered ${res.status} ${res.statusText}`,
      )
      return { status: 'error' }
    }
    let body: { assignments: UserTrackAssignment[] }
    try {
      body = (await res.json()) as { assignments: UserTrackAssignment[] }
    } catch (error) {
      console.error('list user tracks failed: not JSON', error)
      return { status: 'error' }
    }
    return { status: 'ok', assignments: body.assignments }
  })
