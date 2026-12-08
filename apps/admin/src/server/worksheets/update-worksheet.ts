import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '#/lib/auth'

import type { Worksheet } from './get-worksheet'

// The fields the edit form sends. The form always sends both, so the
// PATCH body is never empty.
export type UpdateWorksheetInput = {
  worksheetId: string
  title: string
  isPublished: boolean
}

// The outcome of one update attempt. Message holds the API error
// text for a 400, so the form shows the cause. Null means the
// generic retry wording.
export type UpdateWorksheetResult =
  | { status: 'ok'; worksheet: Worksheet }
  | { status: 'not-found' }
  | { status: 'error'; message: string | null }

// Parses a JSON response body, or null when the body is not valid
// JSON. This keeps a throw from leaving the handler.
async function parseJsonBody<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T
  } catch (error) {
    console.error(
      'update worksheet failed: the response body was not JSON',
      error,
    )
    return null
  }
}

// Server only. Forwards the incoming cookie header to the API and
// patches the title and the publish flag of one worksheet. A 404
// maps to the not-found status, like getWorksheet does.
export const updateWorksheet = createServerFn({ method: 'POST' })
  .validator((input: UpdateWorksheetInput) => input)
  .handler(async ({ data }): Promise<UpdateWorksheetResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/worksheets/${encodeURIComponent(data.worksheetId)}`,
        {
          method: 'PATCH',
          headers: {
            'content-type': 'application/json',
            ...(cookie ? { cookie } : {}),
          },
          body: JSON.stringify({
            title: data.title,
            isPublished: data.isPublished,
          }),
        },
      )
    } catch (error) {
      console.error('update worksheet failed: the API request threw', error)
      return { status: 'error', message: null }
    }
    if (res.status === 404) {
      return { status: 'not-found' }
    }
    if (!res.ok) {
      console.error(
        `update worksheet failed: the API answered ${res.status} ${res.statusText}`,
      )
      // Only a 400 body is user facing. Its causes are actionable,
      // like an empty title or a title over 255 characters. Other
      // statuses show the generic wording.
      const body = await parseJsonBody<{ error?: unknown }>(res)
      const message =
        res.status === 400 && typeof body?.error === 'string'
          ? body.error
          : null
      return { status: 'error', message }
    }
    const worksheet = await parseJsonBody<Worksheet>(res)
    return worksheet
      ? { status: 'ok', worksheet }
      : { status: 'error', message: null }
  })
