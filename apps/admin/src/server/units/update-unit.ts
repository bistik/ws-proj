import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

import type { Unit } from './list-units'

export type UpdateUnitInput = {
  unitId: string
  title: string
}

// The outcome of one update attempt. Message holds the API error
// text for a 400, so the form shows the cause. Null means the
// generic retry wording.
export type UpdateUnitResult =
  | { status: 'ok'; unit: Unit }
  | { status: 'not-found' }
  | { status: 'error'; message: string | null }

// Parses a JSON response body, or null when the body is not valid
// JSON. This keeps a throw from leaving the handler.
async function parseJsonBody<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T
  } catch (error) {
    console.error('update unit failed: the response body was not JSON', error)
    return null
  }
}

// Server only. Forwards the incoming cookie header to the API and
// patches the title of one unit. A 404 maps to the not-found
// status, like getUnit does.
export const updateUnit = createServerFn({ method: 'POST' })
  .validator((input: UpdateUnitInput) => input)
  .handler(async ({ data }): Promise<UpdateUnitResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/units/${encodeURIComponent(data.unitId)}`,
        {
          method: 'PATCH',
          headers: {
            'content-type': 'application/json',
            ...(cookie ? { cookie } : {}),
          },
          body: JSON.stringify({ title: data.title }),
        },
      )
    } catch (error) {
      console.error('update unit failed: the API request threw', error)
      return { status: 'error', message: null }
    }
    if (res.status === 404) {
      return { status: 'not-found' }
    }
    if (!res.ok) {
      console.error(
        `update unit failed: the API answered ${res.status} ${res.statusText}`,
      )
      // Only a 400 body is user facing. Its causes are actionable,
      // like an empty title or a title over 200 characters.
      const body = await parseJsonBody<{ error?: unknown }>(res)
      const message =
        res.status === 400 && typeof body?.error === 'string'
          ? body.error
          : null
      return { status: 'error', message }
    }
    const unit = await parseJsonBody<Unit>(res)
    return unit ? { status: 'ok', unit } : { status: 'error', message: null }
  })
