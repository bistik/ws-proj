import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'
import { parseJsonBody } from '@/lib/parse-json-body'

// The delete option payload.
export type DeleteQuestionOptionInput = {
  worksheetId: string
  questionId: string
  optionId: string
}

// The outcome of one delete attempt. Null message means generic wording.
export type DeleteQuestionOptionResult =
  { status: 'ok' } | { status: 'error'; message: string | null }

// Server only. Forwards the incoming cookie header to the API and
// soft-deletes one option of a choice question.
export const deleteQuestionOption = createServerFn({ method: 'POST' })
  .validator((input: DeleteQuestionOptionInput) => input)
  .handler(async ({ data }): Promise<DeleteQuestionOptionResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/worksheets/${encodeURIComponent(data.worksheetId)}/questions/${encodeURIComponent(data.questionId)}/options/${encodeURIComponent(data.optionId)}`,
        {
          method: 'DELETE',
          headers: cookie ? { cookie } : {},
        },
      )
    } catch (error) {
      console.error(
        'delete question option failed: the API request threw',
        error,
      )
      return { status: 'error', message: null }
    }
    if (res.status === 204) {
      return { status: 'ok' }
    }
    if (!res.ok) {
      console.error(
        `delete question option failed: the API answered ${res.status} ${res.statusText}`,
      )
      const body = await parseJsonBody<{ error?: unknown }>(
        res,
        'delete question option',
      )
      const message = typeof body?.error === 'string' ? body.error : null
      return { status: 'error', message }
    }
    return { status: 'error', message: null }
  })
