import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'
import { parseJsonBody } from '@/lib/parse-json-body'

import type { QuestionOption } from './get-question'

// The add option payload.
export type AddQuestionOptionInput = {
  worksheetId: string
  questionId: string
  label: string
  isCorrect: boolean
}

// The outcome of one add attempt. Null message means generic wording.
export type AddQuestionOptionResult =
  | { status: 'ok'; option: QuestionOption }
  | { status: 'error'; message: string | null }

// Server only. Forwards the incoming cookie header to the API and
// adds one option at the next position of a choice question.
export const addQuestionOption = createServerFn({ method: 'POST' })
  .validator((input: AddQuestionOptionInput) => input)
  .handler(async ({ data }): Promise<AddQuestionOptionResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/worksheets/${encodeURIComponent(data.worksheetId)}/questions/${encodeURIComponent(data.questionId)}/options`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(cookie ? { cookie } : {}),
          },
          body: JSON.stringify({
            label: data.label,
            isCorrect: data.isCorrect,
          }),
        },
      )
    } catch (error) {
      console.error('add question option failed: the API request threw', error)
      return { status: 'error', message: null }
    }
    if (!res.ok) {
      console.error(
        `add question option failed: the API answered ${res.status} ${res.statusText}`,
      )
      const body = await parseJsonBody<{ error?: unknown }>(
        res,
        'add question option',
      )
      const message = typeof body?.error === 'string' ? body.error : null
      return { status: 'error', message }
    }
    const option = await parseJsonBody<QuestionOption>(
      res,
      'add question option',
    )
    return option
      ? { status: 'ok', option }
      : { status: 'error', message: null }
  })
