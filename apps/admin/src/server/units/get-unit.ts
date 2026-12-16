import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

import type { Unit } from './list-units'

// One unit with the title of its active track from the API.
type UnitWithTrack = Unit & { trackTitle: string | null }

// The result of one unit fetch. Not-found covers a unit that is
// unknown, soft-deleted, or owned by another user. Error covers
// every other API failure.
export type UnitResult =
  | { status: 'ok'; unit: UnitWithTrack }
  | { status: 'not-found' }
  | { status: 'error' }

// Server only. Fetches one unit of the user. Forwards the incoming
// cookie header to the API.
export const getUnit = createServerFn({ method: 'GET' })
  .validator((input: { unitId: string }) => input)
  .handler(async ({ data }): Promise<UnitResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/units/${encodeURIComponent(data.unitId)}`,
        { headers: cookie ? { cookie } : {} },
      )
    } catch (error) {
      console.error('get unit failed: the API request threw', error)
      return { status: 'error' }
    }
    if (res.status === 404) {
      return { status: 'not-found' }
    }
    if (!res.ok) {
      console.error(
        `get unit failed: the API answered ${res.status} ${res.statusText}`,
      )
      return { status: 'error' }
    }
    let unit: UnitWithTrack
    try {
      unit = (await res.json()) as UnitWithTrack
    } catch (error) {
      console.error('get unit failed: the response body was not JSON', error)
      return { status: 'error' }
    }
    return { status: 'ok', unit }
  })
