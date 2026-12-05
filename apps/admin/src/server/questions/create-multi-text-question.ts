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

// One answer slot of a multi text question. The form sends the list
// in display order; the server numbers slotIndex from 1.
export type MultiTextSlotInput = {
  slotLabel: string | null
  expectedAnswer: string | null
}

// The multi text form payload.
export type MultiTextQuestionInput = {
  worksheetId: string
  promptText: string
  points: number
  answerSlots: MultiTextSlotInput[]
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
// creates one multi_text question at the end of the worksheet. Null
// on any error, so the page can show a message and keep the values.
export const createMultiTextQuestion = createServerFn({ method: 'POST' })
  .validator((input: MultiTextQuestionInput) => input)
  .handler(async ({ data }) => {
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
            questionType: 'multi_text',
            promptText: data.promptText,
            points: data.points,
            answerSlots: data.answerSlots.map((slot, index) => ({
              slotIndex: index + 1,
              slotLabel: slot.slotLabel,
              expectedAnswer: slot.expectedAnswer,
            })),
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
