import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'
import { parseJsonBody } from '@/lib/parse-json-body'

import type { BadgeSetting } from './get-badge-setting'

// The outcome of one save attempt. Message holds the API error text
// for a 400, so the section can show the cause.
export type SaveBadgeSettingResult =
  | { status: 'ok'; badgeSetting: BadgeSetting }
  | { status: 'error'; message: string | null }

// Server only. Forwards the incoming cookie header and the three badge
// ids to the API and creates or replaces the shared setting.
export const saveBadgeSetting = createServerFn({ method: 'POST' })
  .validator((input: BadgeSetting) => input)
  .handler(async ({ data }): Promise<SaveBadgeSettingResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(`${API_URL}/api/v1/badge-settings`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(cookie ? { cookie } : {}),
        },
        body: JSON.stringify(data),
      })
    } catch (error) {
      console.error('save badge setting failed: the API request threw', error)
      return { status: 'error', message: null }
    }
    if (!res.ok) {
      console.error(
        `save badge setting failed: the API answered ${res.status} ${res.statusText}`,
      )
      const body = await parseJsonBody<{ error?: unknown }>(
        res,
        'save badge setting',
      )
      const message =
        res.status === 400 && typeof body?.error === 'string'
          ? body.error
          : null
      return { status: 'error', message }
    }
    const body = await parseJsonBody<{ badgeSetting?: BadgeSetting }>(
      res,
      'save badge setting',
    )
    if (!body?.badgeSetting) {
      return { status: 'error', message: null }
    }
    return { status: 'ok', badgeSetting: body.badgeSetting }
  })
