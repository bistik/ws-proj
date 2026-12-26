import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'
import { parseJsonBody } from '@/lib/parse-json-body'

import type { Worksheet } from './get-worksheet'

export type MoveWorksheetDirection = 'up' | 'down'

export type MoveWorksheetInput = {
  worksheetId: string
  direction: MoveWorksheetDirection
}

// The outcome of one move attempt. Message holds the API error text
// when present. Null means the generic retry wording.
export type MoveWorksheetResult =
  | { status: 'ok'; worksheet: Worksheet }
  | { status: 'error'; message: string | null }

// Server only. Forwards the incoming cookie header to the API and
// moves one worksheet one step inside its unit.
export const moveWorksheet = createServerFn({ method: 'POST' })
  .validator((input: MoveWorksheetInput) => input)
  .handler(async ({ data }): Promise<MoveWorksheetResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/worksheets/${encodeURIComponent(data.worksheetId)}/move`,
        {
          method: 'PATCH',
          headers: {
            'content-type': 'application/json',
            ...(cookie ? { cookie } : {}),
          },
          body: JSON.stringify({ direction: data.direction }),
        },
      )
    } catch (error) {
      console.error('move worksheet failed: the API request threw', error)
      return { status: 'error', message: null }
    }
    if (!res.ok) {
      console.error(
        `move worksheet failed: the API answered ${res.status} ${res.statusText}`,
      )
      const body = await parseJsonBody<{ error?: unknown }>(
        res,
        'move worksheet',
      )
      const message = typeof body?.error === 'string' ? body.error : null
      return { status: 'error', message }
    }
    const worksheet = await parseJsonBody<Worksheet>(res, 'move worksheet')
    return worksheet
      ? { status: 'ok', worksheet }
      : { status: 'error', message: null }
  })
