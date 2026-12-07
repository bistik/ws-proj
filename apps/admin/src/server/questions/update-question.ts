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

// One answer slot the edit form sends. slotIndex keys the row to
// the slot the API updates. The label and the answer are nullable,
// like the API input.
export type UpdateQuestionSlotInput = {
  slotIndex: number
  slotLabel: string | null
  expectedAnswer: string | null
}

// One option the edit form sends. The id keys the row to the option
// the API updates in place. The label and the correct mark change,
// the order and the count stay unchanged.
export type UpdateQuestionOptionInput = {
  id: string
  label: string
  isCorrect: boolean
}

// The fields the edit form sends: the scalar fields, plus the label
// and the expected answer of every answer slot of a text question,
// plus the label and the correct mark of every option of a choice
// question.
export type UpdateQuestionInput = {
  worksheetId: string
  questionId: string
  position: number
  promptText: string
  points: number
  answerSlots?: UpdateQuestionSlotInput[]
  options?: UpdateQuestionOptionInput[]
}

// Parses a JSON response body, or null when the body is not valid
// JSON. This keeps a throw from leaving the handler.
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

// The outcome of one update attempt. On failure, message holds the
// error text of the API when the body carries one, for example
// "Position already in use". Null means the generic retry wording.
export type UpdateQuestionResult =
  | { status: 'ok'; question: Question }
  | { status: 'error'; message: string | null }

// Server only. Forwards the incoming cookie header to the API and
// patches the scalar fields of one question. On error the result
// carries the API message when present, so the page can show it.
export const updateQuestion = createServerFn({ method: 'POST' })
  .validator((input: UpdateQuestionInput) => input)
  .handler(async ({ data }): Promise<UpdateQuestionResult> => {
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
            ...(data.answerSlots
              ? { answerSlots: data.answerSlots }
              : {}),
            ...(data.options ? { options: data.options } : {}),
          }),
        },
      )
    } catch (error) {
      console.error('update question failed: the API request threw', error)
      return { status: 'error', message: null }
    }
    if (!res.ok) {
      console.error(
        `update question failed: the API answered ${res.status} ${res.statusText}`,
      )
      // The API answers every error with the ErrorSchema body
      // { "error": "<message>" }. A 400 carries the actionable
      // causes: a duplicate position or locked points.
      const body = await parseJsonBody<{ error?: unknown }>(res)
      const message = typeof body?.error === 'string' ? body.error : null
      return { status: 'error', message }
    }
    const question = await parseJsonBody<Question>(res)
    return question
      ? { status: 'ok', question }
      : { status: 'error', message: null }
  })
