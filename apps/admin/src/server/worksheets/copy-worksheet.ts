import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'
import { parseJsonBody } from '@/lib/parse-json-body'

import type { Worksheet } from './get-worksheet'

// The outcome of one copy attempt. On failure, message holds the
// error text of the API when the body carries one. Null means the
// generic retry wording.
type CopyWorksheetResult =
  | { status: 'ok'; worksheet: Worksheet }
  | { status: 'error'; message: string | null }

// Server only. Forwards the incoming cookie header to the API and
// creates a draft copy of one worksheet. On error the result carries
// the API message when present.
export const copyWorksheet = createServerFn({ method: 'POST' })
  .validator((input: { worksheetId: string }) => input)
  .handler(async ({ data }): Promise<CopyWorksheetResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/worksheets/${encodeURIComponent(data.worksheetId)}/copy`,
        {
          method: 'POST',
          headers: cookie ? { cookie } : {},
        },
      )
    } catch (error) {
      console.error('copy worksheet failed: the API request threw', error)
      return { status: 'error', message: null }
    }
    if (!res.ok) {
      console.error(
        `copy worksheet failed: the API answered ${res.status} ${res.statusText}`,
      )
      const body = await parseJsonBody<{ error?: unknown }>(
        res,
        'copy worksheet',
      )
      const message = typeof body?.error === 'string' ? body.error : null
      return { status: 'error', message }
    }
    const worksheet = await parseJsonBody<Worksheet>(res, 'copy worksheet')
    return worksheet
      ? { status: 'ok', worksheet }
      : { status: 'error', message: null }
  })
