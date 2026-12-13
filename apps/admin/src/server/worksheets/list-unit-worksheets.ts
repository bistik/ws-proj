import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

import type { ListWorksheetsResult } from './list-worksheets'

// Server only. Lists the worksheets of one unit through the unitId
// filter of the API list endpoint. Forwards the incoming cookie
// header to the API. Null on an API error, so the page can show an
// empty table.
export const listUnitWorksheets = createServerFn({ method: 'GET' })
  .validator((input: { unitId: string }) => input)
  .handler(async ({ data }) => {
    // Page 1, up to 100 rows, newest first, like the worksheets index.
    const query = new URLSearchParams({
      page: '1',
      limit: '100',
      order: 'desc',
      unitId: data.unitId,
    })
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(`${API_URL}/api/v1/worksheets?${query}`, {
        headers: cookie ? { cookie } : {},
      })
    } catch (error) {
      console.error('list unit worksheets failed: the API request threw', error)
      return null
    }
    if (!res.ok) {
      console.error(
        `list unit worksheets failed: the API answered ${res.status} ${res.statusText}`,
      )
      return null
    }
    return (await res.json()) as ListWorksheetsResult
  })
