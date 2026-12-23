import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'
import { parseJsonBody } from '@/lib/parse-json-body'

// The three roles of the shared worksheet reward badge setting.
export type BadgeSetting = {
  completionBadgeId: string
  silverBadgeId: string
  goldBadgeId: string
}

// The outcome of reading the shared setting. A null setting means the
// admin has not saved one yet.
export type GetBadgeSettingResult =
  | { status: 'ok'; badgeSetting: BadgeSetting | null }
  | { status: 'error' }

// Server only. Forwards the incoming cookie header to the API and reads
// the global badge setting.
export const getBadgeSetting = createServerFn({ method: 'GET' }).handler(
  async (): Promise<GetBadgeSettingResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(`${API_URL}/api/v1/badge-settings`, {
        headers: cookie ? { cookie } : {},
      })
    } catch (error) {
      console.error('get badge setting failed: the API request threw', error)
      return { status: 'error' }
    }
    if (!res.ok) {
      console.error(
        `get badge setting failed: the API answered ${res.status} ${res.statusText}`,
      )
      return { status: 'error' }
    }
    const body = await parseJsonBody<{
      badgeSetting?: BadgeSetting | null
    }>(res, 'get badge setting')
    if (!body) {
      return { status: 'error' }
    }
    return { status: 'ok', badgeSetting: body.badgeSetting ?? null }
  },
)
