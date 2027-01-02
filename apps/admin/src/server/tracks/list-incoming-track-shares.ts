import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

// One pending incoming track share.
export type IncomingTrackShare = {
  id: string
  trackId: string
  trackTitle: string
  status: 'pending'
  createdAt: string
}

type Assignment = {
  id: string
  trackId: string
  trackTitle: string
  status: 'pending' | 'accepted'
  createdAt: string
}

export type ListIncomingTrackSharesResult =
  | { status: 'ok'; shares: IncomingTrackShare[] }
  | { status: 'error' }

// Server only. Lists the pending track shares sent to the user.
export const listIncomingTrackShares = createServerFn({
  method: 'GET',
}).handler(async (): Promise<ListIncomingTrackSharesResult> => {
  const cookie = getRequest().headers.get('cookie')
  let res: Response
  try {
    res = await fetch(`${API_URL}/api/v1/tracks/assignments?limit=100`, {
      headers: cookie ? { cookie } : {},
    })
  } catch (error) {
    console.error(
      'list incoming track shares failed: the API request threw',
      error,
    )
    return { status: 'error' }
  }
  if (!res.ok) {
    console.error(
      `list incoming track shares failed: the API answered ${res.status} ${res.statusText}`,
    )
    return { status: 'error' }
  }
  let body: { assignments: Assignment[] }
  try {
    body = (await res.json()) as { assignments: Assignment[] }
  } catch (error) {
    console.error('list incoming track shares failed: not JSON', error)
    return { status: 'error' }
  }
  const shares = body.assignments
    .filter((row) => row.status === 'pending')
    .map((row) => ({ ...row, status: 'pending' as const }))
  return { status: 'ok', shares }
})
