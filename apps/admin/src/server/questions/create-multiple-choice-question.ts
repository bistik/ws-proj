import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '#/lib/auth'

// The created question, owner view. See QuestionSchema in the API
// for the full shape.
export type Question = {
  id: string
  worksheetId: string
  questionType: string
  position: number
  promptText: string | null
  points: number
}

// One option of a multiple choice question. The form sends the list
// in display order; the server numbers position from 1.
export type MultipleChoiceOptionInput = {
  label: string
  isCorrect: boolean
}

// The multiple choice form payload.
export type MultipleChoiceQuestionInput = {
  worksheetId: string
  promptText: string
  points: number
  options: MultipleChoiceOptionInput[]
}

// Parses a JSON response body, or null when the body is not valid
// JSON. This keeps a throw from leaving the handler.
async function parseJsonBody<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T
  } catch (error) {
    console.error(
      'create question failed: the response body was not JSON',
      error,
    )
    return null
  }
}

// The outcome of one create attempt. On failure, message holds the
// error text of the API when the body carries one, for example the
// published worksheet wording. Null means the generic retry wording.
export type CreateMultipleChoiceQuestionResult =
  | { status: 'ok'; question: Question }
  | { status: 'error'; message: string | null }

// Server only. Forwards the incoming cookie header to the API and
// creates one multiple_choice question at the end of the worksheet.
// On error the result carries the API message when present, so the
// page can show it and keep the values.
export const createMultipleChoiceQuestion = createServerFn({ method: 'POST' })
  .validator((input: MultipleChoiceQuestionInput) => input)
  .handler(async ({ data }): Promise<CreateMultipleChoiceQuestionResult> => {
    const cookie = getRequest().headers.get('cookie')

    // The body sets no position. The API assigns the largest active
    // position of the worksheet plus 1 and returns it in the response.
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/worksheets/${encodeURIComponent(data.worksheetId)}/questions`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(cookie ? { cookie } : {}),
          },
          body: JSON.stringify({
            questionType: 'multiple_choice',
            promptText: data.promptText,
            points: data.points,
            options: data.options.map((option, index) => ({
              label: option.label,
              position: index + 1,
              isCorrect: option.isCorrect,
            })),
          }),
        },
      )
    } catch (error) {
      console.error('create question failed: the API request threw', error)
      return { status: 'error', message: null }
    }
    if (!res.ok) {
      console.error(
        `create question failed: the API answered ${res.status} ${res.statusText}`,
      )
      // The API answers every error with the ErrorSchema body
      // { "error": "<message>" }. A 400 carries the actionable
      // causes, like a published worksheet.
      const body = await parseJsonBody<{ error?: unknown }>(res)
      const message = typeof body?.error === 'string' ? body.error : null
      return { status: 'error', message }
    }
    const question = await parseJsonBody<Question>(res)
    return question
      ? { status: 'ok', question }
      : { status: 'error', message: null }
  })
