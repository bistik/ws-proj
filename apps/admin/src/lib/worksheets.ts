import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from './auth'

export type Worksheet = {
  id: string
  title: string
  createdAt: string
}

// Server only. Forwards the incoming cookie header to the API. The API
// filters by owner and hides soft-deleted worksheets. Null on an API
// error, so the page can show an empty table.
export const listWorksheets = createServerFn({ method: 'GET' }).handler(
  async () => {
    const cookie = getRequest().headers.get('cookie')
    const res = await fetch(`${API_URL}/api/v1/worksheets`, {
      headers: cookie ? { cookie } : {},
    })
    if (!res.ok) {
      return null
    }
    return (await res.json()) as { worksheets: Worksheet[] }
  },
)
