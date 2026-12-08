import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

import type { Question } from './create-short-text-question'

// The result of the question list. Error covers every API failure,
// including a missing worksheet. The worksheet fetch of the detail
// page handles the not-found state, so an error shows an empty table.
export type ListQuestionsResult =
  { status: 'ok'; questions: Question[] } | { status: 'error' }

// Server only. Forwards the incoming cookie header to the API and
// lists all active questions of one worksheet. The API orders the
// rows by position. Error status on an API error, so the page can
// show an empty table.
export const listQuestions = createServerFn({ method: 'GET' })
  .validator((input: { worksheetId: string }) => input)
  .handler(async ({ data }) => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/worksheets/${encodeURIComponent(data.worksheetId)}/questions`,
        { headers: cookie ? { cookie } : {} },
      )
    } catch (error) {
      console.error('list questions failed: the API request threw', error)
      return { status: 'error' }
    }
    if (!res.ok) {
      console.error(
        `list questions failed: the API answered ${res.status} ${res.statusText}`,
      )
      return { status: 'error' }
    }
    try {
      const body = (await res.json()) as { questions: Question[] }
      return { status: 'ok', questions: body.questions }
    } catch (error) {
      console.error(
        'list questions failed: the response body was not JSON',
        error,
      )
      return { status: 'error' }
    }
  })
