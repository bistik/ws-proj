import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'
import { parseJsonBody } from '@/lib/parse-json-body'

import type { Worksheet } from './get-worksheet'

// The fields the edit form sends. The form always sends the title
// and the publish flag, so the PATCH body is never empty. The unit
// goes in the body only when it changed. Null clears the link.
// Undefined changes nothing.
export type UpdateWorksheetInput = {
  worksheetId: string
  title: string
  isPublished: boolean
  unitId?: string | null
}

// The outcome of one update attempt. Message holds the API error
// text for a 400, so the form shows the cause. Null means the
// generic retry wording.
export type UpdateWorksheetResult =
  | { status: 'ok'; worksheet: Worksheet }
  | { status: 'not-found' }
  | { status: 'error'; message: string | null }

// Server only. Forwards the incoming cookie header to the API and
// patches the title and the publish flag of one worksheet. It sends
// the unit only when the form changed it. A 404 maps to the
// not-found status, like getWorksheet does.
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
            // Undefined drops the key, so the API keeps the stored
            // unit. This covers a stale unitId of a soft-deleted
            // unit.
            ...(data.unitId !== undefined ? { unitId: data.unitId } : {}),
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
      const body = await parseJsonBody<{ error?: unknown }>(
        res,
        'update worksheet',
      )
      const message =
        res.status === 400 && typeof body?.error === 'string'
          ? body.error
          : null
      return { status: 'error', message }
    }
    const worksheet = await parseJsonBody<Worksheet>(res, 'update worksheet')
    return worksheet
      ? { status: 'ok', worksheet }
      : { status: 'error', message: null }
  })
