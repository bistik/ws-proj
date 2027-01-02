import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

// One pending outgoing track share with the target user name.
export type OutgoingTrackShare = {
  id: string
  trackId: string
  trackTitle: string
  userId: string
  userName: string
  status: 'pending'
  createdAt: string
}

export type ListOutgoingTrackSharesResult =
  | { status: 'ok'; shares: OutgoingTrackShare[] }
  | { status: 'error' }

// Server only. Lists the pending track shares sent by the user.
export const listOutgoingTrackShares = createServerFn({
  method: 'GET',
}).handler(async (): Promise<ListOutgoingTrackSharesResult> => {
  const cookie = getRequest().headers.get('cookie')
  let res: Response
  try {
    res = await fetch(
      `${API_URL}/api/v1/tracks/assignments/outgoing?limit=100`,
      { headers: cookie ? { cookie } : {} },
    )
  } catch (error) {
    console.error(
      'list outgoing track shares failed: the API request threw',
      error,
    )
    return { status: 'error' }
  }
  if (!res.ok) {
    console.error(
      `list outgoing track shares failed: the API answered ${res.status} ${res.statusText}`,
    )
    return { status: 'error' }
  }
  let body: { assignments: OutgoingTrackShare[] }
  try {
    body = (await res.json()) as { assignments: OutgoingTrackShare[] }
  } catch (error) {
    console.error('list outgoing track shares failed: not JSON', error)
    return { status: 'error' }
  }
  return { status: 'ok', shares: body.assignments }
})
