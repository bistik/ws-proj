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

// One answer slot of a short text question. The form sends exactly
// one.
export type ShortTextQuestionInput = {
  worksheetId: string
  promptText: string
  points: number
  slotLabel: string | null
  expectedAnswer: string | null
}

// Parses a JSON response body, or null when the body is not valid
// JSON. This keeps the "null on any error" promise of the handler.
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

// Server only. Forwards the incoming cookie header to the API and
// creates one short_text question at the end of the worksheet. Null
// on any error, so the page can show a message and keep the values.
export const createShortTextQuestion = createServerFn({ method: 'POST' })
  .validator((input: ShortTextQuestionInput) => input)
  .handler(async ({ data }) => {
    const cookie = getRequest().headers.get('cookie')

    // The API sets no position. Read the active questions first, so
    // the new question lands after the last one.
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/worksheets/${data.worksheetId}/questions`,
        { headers: cookie ? { cookie } : {} },
      )
    } catch (error) {
      console.error('create question failed: the list request threw', error)
      return null
    }
    if (!res.ok) {
      console.error(
        `create question failed: the list request answered ${res.status} ${res.statusText}`,
      )
      return null
    }
    const list = await parseJsonBody<{
      questions: { position: number }[]
    }>(res)
    if (!list) {
      return null
    }
    // The list is ordered by position. Append after the last item:
    // a count would reuse a position after a delete or a reorder
    // left a gap.
    const last = list.questions.at(-1)
    const position = last ? last.position + 1 : 1

    try {
      res = await fetch(
        `${API_URL}/api/v1/worksheets/${data.worksheetId}/questions`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(cookie ? { cookie } : {}),
          },
          body: JSON.stringify({
            position,
            questionType: 'short_text',
            promptText: data.promptText,
            points: data.points,
            answerSlots: [
              {
                slotIndex: 1,
                slotLabel: data.slotLabel,
                expectedAnswer: data.expectedAnswer,
              },
            ],
          }),
        },
      )
    } catch (error) {
      console.error('create question failed: the API request threw', error)
      return null
    }
    if (!res.ok) {
      console.error(
        `create question failed: the API answered ${res.status} ${res.statusText}`,
      )
      return null
    }
    return parseJsonBody<Question>(res)
  })
