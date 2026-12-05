import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from './auth'

export type Worksheet = {
  id: string
  title: string
  createdAt: string
}

// Server only. Forwards the incoming cookie header to the API and
// creates one worksheet. Null on any error, so the page can show a
// message and keep the form values.
export const createWorksheet = createServerFn({ method: 'POST' })
  .validator((input: { title: string }) => input)
  .handler(async ({ data }) => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(`${API_URL}/api/v1/worksheets`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(cookie ? { cookie } : {}),
        },
        body: JSON.stringify({ title: data.title }),
      })
    } catch (error) {
      console.error('create worksheet failed: the API request threw', error)
      return null
    }
    if (!res.ok) {
      console.error(
        `create worksheet failed: the API answered ${res.status} ${res.statusText}`,
      )
      return null
    }
    return (await res.json()) as Worksheet
  })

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

// Server only. Forwards the incoming cookie header to the API. The API
// filters by owner and hides soft-deleted worksheets. The limit of 100
// matches the API maximum, so the table shows up to 100 rows. Null on
// an API error, so the page can show an empty table.
export const listWorksheets = createServerFn({ method: 'GET' }).handler(
  async () => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(`${API_URL}/api/v1/worksheets?limit=100`, {
        headers: cookie ? { cookie } : {},
      })
    } catch (error) {
      console.error('list worksheets failed: the API request threw', error)
      return null
    }
    if (!res.ok) {
      console.error(
        `list worksheets failed: the API answered ${res.status} ${res.statusText}`,
      )
      return null
    }
    return (await res.json()) as { worksheets: Worksheet[]; total: number }
  },
)
