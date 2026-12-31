import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

// One user row from the API. The picker and the Users page share it.
export type UserOption = {
  id: string
  name: string
  email: string
  role: string
}

type ListUsersResult = {
  users: UserOption[]
  page: number
  limit: number
  total: number
}

type ListUsersInput = {
  page: number
  limit: number
  search?: string
  searchField?: 'name' | 'email'
}

// Server only. Lists one page of users and forwards the cookie header.
// Null on any error, so the page can show its own message.
export const listUsers = createServerFn({ method: 'GET' })
  .validator((input: ListUsersInput) => input)
  .handler(async ({ data }): Promise<ListUsersResult | null> => {
    const query = new URLSearchParams({
      page: String(data.page),
      limit: String(data.limit),
    })
    if (data.search !== undefined) {
      query.set('search', data.search)
    }
    if (data.searchField !== undefined) {
      query.set('searchField', data.searchField)
    }
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(`${API_URL}/api/v1/users?${query}`, {
        headers: cookie ? { cookie } : {},
      })
    } catch (error) {
      console.error('list users failed: the API request threw', error)
      return null
    }
    if (!res.ok) {
      console.error(
        `list users failed: the API answered ${res.status} ${res.statusText}`,
      )
      return null
    }
    try {
      return (await res.json()) as ListUsersResult
    } catch (error) {
      console.error('list users failed: not JSON', error)
      return null
    }
  })
