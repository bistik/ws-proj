import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

import type { Unit } from './list-units'

// Server only. Forwards the incoming cookie header to the API and
// creates one unit. Null on any error, so the page can show a
// message and keep the form values.
export const createUnit = createServerFn({ method: 'POST' })
  .validator((input: { title: string }) => input)
  .handler(async ({ data }) => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(`${API_URL}/api/v1/units`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(cookie ? { cookie } : {}),
        },
        body: JSON.stringify({ title: data.title }),
      })
    } catch (error) {
      console.error('create unit failed: the API request threw', error)
      return null
    }
    if (!res.ok) {
      console.error(
        `create unit failed: the API answered ${res.status} ${res.statusText}`,
      )
      return null
    }
    return (await res.json()) as Unit
  })
