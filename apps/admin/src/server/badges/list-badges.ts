import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

// One badge in a JSON response of the API.
export type Badge = {
  id: string
  title: string
  url: string
  createdBy: string | null
  createdAt: string
  updatedAt: string
}

export type ListBadgesInput = {
  page: number
  limit: number
  order: 'asc' | 'desc'
}

export type ListBadgesResult = {
  badges: Badge[]
  page: number
  limit: number
  total: number
}

// Server only. Forwards the incoming cookie header to the API. The
// API returns the shared active badges and hides soft-deleted badges.
// Null on an API error, so the page can show an empty table.
export const listBadges = createServerFn({ method: 'GET' })
  .validator((input: ListBadgesInput) => input)
  .handler(async ({ data }) => {
    const query = new URLSearchParams({
      page: String(data.page),
      limit: String(data.limit),
      order: data.order,
    })
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(`${API_URL}/api/v1/badges?${query}`, {
        headers: cookie ? { cookie } : {},
      })
    } catch (error) {
      console.error('list badges failed: the API request threw', error)
      return null
    }
    if (!res.ok) {
      console.error(
        `list badges failed: the API answered ${res.status} ${res.statusText}`,
      )
      return null
    }
    return (await res.json()) as ListBadgesResult
  })
