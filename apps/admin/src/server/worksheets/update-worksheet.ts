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

// The outcome of one update attempt. On failure, message holds the
// error text of the API when the body carries one. Null means the
// generic retry wording.
export type UpdateWorksheetResult =
  | { status: 'ok'; worksheet: Worksheet }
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
// patches the title and the publish flag of one worksheet. On error
// the result carries the API message when present, so the page can
// show it.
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
    if (!res.ok) {
      console.error(
        `update worksheet failed: the API answered ${res.status} ${res.statusText}`,
      )
      // The API answers every error with the ErrorSchema body
      // { "error": "<message>" }. A 400 carries the actionable
      // causes: an empty title or a title over 255 characters.
      const body = await parseJsonBody<{ error?: unknown }>(res)
      const message = typeof body?.error === 'string' ? body.error : null
      return { status: 'error', message }
    }
    const worksheet = await parseJsonBody<Worksheet>(res)
    return worksheet
      ? { status: 'ok', worksheet }
      : { status: 'error', message: null }
  })
