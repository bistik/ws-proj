import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

import type { PendingFollow } from './list-incoming-follows'

export type ListOutgoingFollowsResult =
  | { status: 'ok'; follows: PendingFollow[] }
  | { status: 'error' }

// Server only. Lists pending follow requests sent by the user.
export const listOutgoingFollows = createServerFn({ method: 'GET' }).handler(
  async (): Promise<ListOutgoingFollowsResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(`${API_URL}/api/v1/follows?view=outgoing&limit=100`, {
        headers: cookie ? { cookie } : {},
      })
    } catch (error) {
      console.error('list outgoing follows failed: the API request threw', error)
      return { status: 'error' }
    }
    if (!res.ok) {
      console.error(
        `list outgoing follows failed: the API answered ${res.status} ${res.statusText}`,
      )
      return { status: 'error' }
    }
    let body: { follows: PendingFollow[] }
    try {
      body = (await res.json()) as { follows: PendingFollow[] }
    } catch (error) {
      console.error('list outgoing follows failed: not JSON', error)
      return { status: 'error' }
    }
    return { status: 'ok', follows: body.follows }
  },
)
