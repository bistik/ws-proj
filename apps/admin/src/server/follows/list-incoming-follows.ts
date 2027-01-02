import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

// One pending follow request with both user summaries.
export type PendingFollow = {
  id: string
  requester: { id: string; name: string; email: string }
  addressee: { id: string; name: string; email: string }
}

export type ListIncomingFollowsResult =
  | { status: 'ok'; follows: PendingFollow[] }
  | { status: 'error' }

// Server only. Lists pending follow requests addressed to the user.
export const listIncomingFollows = createServerFn({ method: 'GET' }).handler(
  async (): Promise<ListIncomingFollowsResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(`${API_URL}/api/v1/follows?view=incoming&limit=100`, {
        headers: cookie ? { cookie } : {},
      })
    } catch (error) {
      console.error('list incoming follows failed: the API request threw', error)
      return { status: 'error' }
    }
    if (!res.ok) {
      console.error(
        `list incoming follows failed: the API answered ${res.status} ${res.statusText}`,
      )
      return { status: 'error' }
    }
    let body: { follows: PendingFollow[] }
    try {
      body = (await res.json()) as { follows: PendingFollow[] }
    } catch (error) {
      console.error('list incoming follows failed: not JSON', error)
      return { status: 'error' }
    }
    return { status: 'ok', follows: body.follows }
  },
)
