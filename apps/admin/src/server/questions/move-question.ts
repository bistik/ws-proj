import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'
import { parseJsonBody } from '@/lib/parse-json-body'

import type { Question } from './update-question'

// One move request for a question of a worksheet.
export type MoveQuestionInput = {
  worksheetId: string
  questionId: string
  direction: 'up' | 'down'
}

// The outcome of one move attempt. Null message means the generic
// retry wording.
export type MoveQuestionResult =
  | { status: 'ok'; question: Question }
  | { status: 'error'; message: string | null }

// Server only. Forwards the cookie header to the API and moves one
// question one step in the given direction.
export const moveQuestion = createServerFn({ method: 'POST' })
  .validator((input: MoveQuestionInput) => input)
  .handler(async ({ data }): Promise<MoveQuestionResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/worksheets/${encodeURIComponent(data.worksheetId)}/questions/${encodeURIComponent(data.questionId)}/move`,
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
      console.error('move question failed: the API request threw', error)
      return { status: 'error', message: null }
    }
    if (!res.ok) {
      console.error(
        `move question failed: the API answered ${res.status} ${res.statusText}`,
      )
      const body = await parseJsonBody<{ error?: unknown }>(
        res,
        'move question',
      )
      const message = typeof body?.error === 'string' ? body.error : null
      return { status: 'error', message }
    }
    const question = await parseJsonBody<Question>(res, 'move question')
    return question
      ? { status: 'ok', question }
      : { status: 'error', message: null }
  })
