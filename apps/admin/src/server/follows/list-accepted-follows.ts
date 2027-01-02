import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

// One accepted follow with both user summaries from the API.
export type AcceptedFollow = {
  id: string
  requester: { id: string; name: string; email: string }
  addressee: { id: string; name: string; email: string }
}

export type ListAcceptedFollowsResult =
  { status: 'ok'; follows: AcceptedFollow[] } | { status: 'error' }

// Server only. Lists the accepted follows of the signed-in user. Forwards
// the incoming cookie header to the API.
export const listAcceptedFollows = createServerFn({ method: 'GET' }).handler(
  async (): Promise<ListAcceptedFollowsResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(`${API_URL}/api/v1/follows?view=accepted&limit=100`, {
        headers: cookie ? { cookie } : {},
      })
    } catch (error) {
      console.error(
        'list accepted follows failed: the API request threw',
        error,
      )
      return { status: 'error' }
    }
    if (!res.ok) {
      console.error(
        `list accepted follows failed: the API answered ${res.status} ${res.statusText}`,
      )
      return { status: 'error' }
    }
    let body: { follows: AcceptedFollow[] }
    try {
      body = (await res.json()) as { follows: AcceptedFollow[] }
    } catch (error) {
      console.error('list accepted follows failed: not JSON', error)
      return { status: 'error' }
    }
    return { status: 'ok', follows: body.follows }
  },
)
