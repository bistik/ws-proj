import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

// One unit in a JSON response of the API.
export type Unit = {
  id: string
  title: string
  userId: string
  trackId: string | null
  createdAt: string
  updatedAt: string
}

// One row of the list, with the worksheet count and owner fields of the unit.
export type UnitWithWorksheets = Unit & {
  worksheetCount: number
  ownerName: string
  ownerEmail: string
  trackTitle: string | null
}

export type ListUnitsInput = {
  page: number
  limit: number
  order: 'asc' | 'desc'
  userId?: string
}

export type ListUnitsResult = {
  units: UnitWithWorksheets[]
  page: number
  limit: number
  total: number
}

// Server only. Forwards the incoming cookie header to the API. The
// API filters by owner and hides soft-deleted units. Null on an API
// error, so the page can show an empty table.
export const listUnits = createServerFn({ method: 'GET' })
  .validator((input: ListUnitsInput) => input)
  .handler(async ({ data }) => {
    const query = new URLSearchParams({
      page: String(data.page),
      limit: String(data.limit),
      order: data.order,
    })
    if (data.userId !== undefined) {
      query.set('userId', data.userId)
    }
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(`${API_URL}/api/v1/units?${query}`, {
        headers: cookie ? { cookie } : {},
      })
    } catch (error) {
      console.error('list units failed: the API request threw', error)
      return null
    }
    if (!res.ok) {
      console.error(
        `list units failed: the API answered ${res.status} ${res.statusText}`,
      )
      return null
    }
    return (await res.json()) as ListUnitsResult
  })
