import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

// The outcome of one delete attempt. On failure, message holds the
// error text of the API when the body carries one, for example the
// published-worksheet message. Null means the generic retry wording.
export type DeleteQuestionResult =
  { status: 'ok' } | { status: 'error'; message: string | null }

// Server only. Forwards the incoming cookie header to the API and
// soft-deletes one question of one worksheet. On error the result
// carries the API message when present, so the page can show it.
export const deleteQuestion = createServerFn({ method: 'POST' })
  .validator((input: { worksheetId: string; questionId: string }) => input)
  .handler(async ({ data }): Promise<DeleteQuestionResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/worksheets/${encodeURIComponent(data.worksheetId)}/questions/${encodeURIComponent(data.questionId)}`,
        { method: 'DELETE', headers: cookie ? { cookie } : {} },
      )
    } catch (error) {
      console.error('delete question failed: the API request threw', error)
      return { status: 'error', message: null }
    }
    if (res.status === 204) {
      return { status: 'ok' }
    }
    if (!res.ok) {
      console.error(
        `delete question failed: the API answered ${res.status} ${res.statusText}`,
      )
      // The API answers every error with the ErrorSchema body
      // { "error": "<message>" }. A 400 carries the published-worksheet
      // cause.
      try {
        const body = (await res.json()) as { error?: unknown }
        const message = typeof body.error === 'string' ? body.error : null
        return { status: 'error', message }
      } catch (error) {
        console.error(
          'delete question failed: the response body was not JSON',
          error,
        )
        return { status: 'error', message: null }
      }
    }
    return { status: 'error', message: null }
  })
