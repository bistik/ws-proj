import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '#/lib/auth'

// The updated question, owner view. See QuestionSchema in the API
// for the full shape.
export type Question = {
  id: string
  worksheetId: string
  questionType: string
  position: number
  promptText: string | null
  points: number
}

// The scalar fields the edit form sends. Options and answer slots
// stay unchanged, so they are not part of the input.
export type UpdateQuestionInput = {
  worksheetId: string
  questionId: string
  position: number
  promptText: string
  points: number
}

// Parses a JSON response body, or null when the body is not valid
// JSON. This keeps the "null on any error" promise of the handler.
async function parseJsonBody<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T
  } catch (error) {
    console.error(
      'update question failed: the response body was not JSON',
      error,
    )
    return null
  }
}

// Server only. Forwards the incoming cookie header to the API and
// patches the scalar fields of one question. Null on any error, so
// the page can show a message and keep the values.
export const updateQuestion = createServerFn({ method: 'POST' })
  .validator((input: UpdateQuestionInput) => input)
  .handler(async ({ data }) => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/worksheets/${encodeURIComponent(data.worksheetId)}/questions/${encodeURIComponent(data.questionId)}`,
        {
          method: 'PATCH',
          headers: {
            'content-type': 'application/json',
            ...(cookie ? { cookie } : {}),
          },
          body: JSON.stringify({
            position: data.position,
            promptText: data.promptText,
            points: data.points,
          }),
        },
      )
    } catch (error) {
      console.error('update question failed: the API request threw', error)
      return null
    }
    if (!res.ok) {
      console.error(
        `update question failed: the API answered ${res.status} ${res.statusText}`,
      )
      return null
    }
    return parseJsonBody<Question>(res)
  })
