import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'
import { parseJsonBody } from '@/lib/parse-json-body'

// The created question, owner view. See QuestionSchema in the API
// for the full shape.
type Question = {
  id: string
  worksheetId: string
  questionType: string
  position: number
  promptText: string | null
}

export type RemixQuestionResult =
  | { status: 'ok'; question: Question }
  | { status: 'error'; message: string | null }

export type RemixQuestionInput = {
  worksheetId: string
  questionId: string
  difficulty: 'easier' | 'same' | 'harder'
  change: 'wording' | 'values' | 'context' | 'all'
  instruction?: string
}

// Server only. Forwards the cookie and remix settings to the API.
// On error the result carries the API message when present.
export const remixQuestion = createServerFn({ method: 'POST' })
  .validator((input: RemixQuestionInput) => input)
  .handler(async ({ data }): Promise<RemixQuestionResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/worksheets/${encodeURIComponent(data.worksheetId)}/questions/${encodeURIComponent(data.questionId)}/remix`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(cookie ? { cookie } : {}),
          },
          body: JSON.stringify({
            difficulty: data.difficulty,
            change: data.change,
            ...(data.instruction ? { instruction: data.instruction } : {}),
          }),
        },
      )
    } catch (error) {
      console.error('remix question failed: the API request threw', error)
      return { status: 'error', message: null }
    }
    if (!res.ok) {
      console.error(
        `remix question failed: the API answered ${res.status} ${res.statusText}`,
      )
      const body = await parseJsonBody<{ error?: unknown }>(
        res,
        'remix question',
      )
      const message = typeof body?.error === 'string' ? body.error : null
      return { status: 'error', message }
    }
    const question = await parseJsonBody<Question>(res, 'remix question')
    return question
      ? { status: 'ok', question }
      : { status: 'error', message: null }
  })
