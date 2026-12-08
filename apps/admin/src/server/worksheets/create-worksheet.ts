import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

import type { Worksheet } from './get-worksheet'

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
