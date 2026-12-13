import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

export type Worksheet = {
  id: string
  title: string
  // The stored unit of the worksheet. Null means no unit. The value
  // stays stored after the unit is soft-deleted.
  unitId: string | null
  isPublished: boolean
  createdAt: string
}

// The result of one worksheet fetch. Not-found covers a worksheet
// that is unknown, soft-deleted, or owned by another user. Error
// covers every other API failure.
export type WorksheetResult =
  | { status: 'ok'; worksheet: Worksheet }
  | { status: 'not-found' }
  | { status: 'error' }

// Server only. Fetches one worksheet of the user. Forwards the
// incoming cookie header to the API.
export const getWorksheet = createServerFn({ method: 'GET' })
  .validator((input: { worksheetId: string }) => input)
  .handler(async ({ data }) => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/worksheets/${encodeURIComponent(data.worksheetId)}`,
        { headers: cookie ? { cookie } : {} },
      )
    } catch (error) {
      console.error('get worksheet failed: the API request threw', error)
      return { status: 'error' }
    }
    if (res.status === 404) {
      return { status: 'not-found' }
    }
    if (!res.ok) {
      console.error(
        `get worksheet failed: the API answered ${res.status} ${res.statusText}`,
      )
      return { status: 'error' }
    }
    try {
      const worksheet = (await res.json()) as Worksheet
      return { status: 'ok', worksheet }
    } catch (error) {
      console.error(
        'get worksheet failed: the response body was not JSON',
        error,
      )
      return { status: 'error' }
    }
  })
