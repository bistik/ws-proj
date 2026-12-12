import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

// The outcome of one delete attempt. On failure, message holds the
// error text of the API when the body carries one, for example the
// not-found message. Null means the generic retry wording.
export type DeleteUnitResult =
  { status: 'ok' } | { status: 'error'; message: string | null }

// Server only. Forwards the incoming cookie header to the API and
// soft-deletes one unit. On error the result carries the API
// message when present, so the page can show it.
export const deleteUnit = createServerFn({ method: 'POST' })
  .validator((input: { unitId: string }) => input)
  .handler(async ({ data }): Promise<DeleteUnitResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/units/${encodeURIComponent(data.unitId)}`,
        { method: 'DELETE', headers: cookie ? { cookie } : {} },
      )
    } catch (error) {
      console.error('delete unit failed: the API request threw', error)
      return { status: 'error', message: null }
    }
    if (res.status === 204) {
      return { status: 'ok' }
    }
    if (!res.ok) {
      console.error(
        `delete unit failed: the API answered ${res.status} ${res.statusText}`,
      )
      // The API answers every error with the ErrorSchema body
      // { "error": "<message>" }.
      try {
        const body = (await res.json()) as { error?: unknown }
        const message = typeof body.error === 'string' ? body.error : null
        return { status: 'error', message }
      } catch (error) {
        console.error(
          'delete unit failed: the response body was not JSON',
          error,
        )
        return { status: 'error', message: null }
      }
    }
    return { status: 'error', message: null }
  })
