import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

import type { Badge } from './list-badges'

// Server only. Forwards the incoming cookie header and the multipart
// body to the API and creates one badge. Null on any error, so the page
// can show a message and keep the form values.
export const createBadge = createServerFn({ method: 'POST' })
  .validator((input: FormData) => input)
  .handler(async ({ data }) => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(`${API_URL}/api/v1/badges`, {
        method: 'POST',
        headers: cookie ? { cookie } : {},
        body: data,
      })
    } catch (error) {
      console.error('create badge failed: the API request threw', error)
      return null
    }
    if (!res.ok) {
      console.error(
        `create badge failed: the API answered ${res.status} ${res.statusText}`,
      )
      return null
    }
    return (await res.json()) as Badge
  })
