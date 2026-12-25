import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'
import { parseJsonBody } from '@/lib/parse-json-body'

import type { QuestionAnswerSlot, QuestionOption } from './get-question'

// The created question, owner view. See QuestionSchema in the API
// for the full shape.
export type Question = {
  id: string
  worksheetId: string
  questionType: string
  position: number
  promptText: string | null
  promptImageUrl: string | null
  options: QuestionOption[]
  answerSlots: QuestionAnswerSlot[]
}

// One answer slot of a short text question. The form sends exactly
// one.
export type ShortTextQuestionInput = {
  worksheetId: string
  promptText: string
  slotLabel: string | null
  expectedAnswer: string | null
  answerFormat: 'text' | 'number'
  fieldSize: 'small' | 'medium' | 'large'
}

// The outcome of one create attempt. On failure, message holds the
// error text of the API when the body carries one, for example the
// published worksheet wording. Null means the generic retry wording.
export type CreateShortTextQuestionResult =
  | { status: 'ok'; question: Question }
  | { status: 'error'; message: string | null }

// Server only. Forwards the incoming cookie header to the API and
// creates one short_text question at the end of the worksheet. On
// error the result carries the API message when present, so the
// page can show it and keep the values.
export const createShortTextQuestion = createServerFn({ method: 'POST' })
  .validator((input: ShortTextQuestionInput) => input)
  .handler(async ({ data }): Promise<CreateShortTextQuestionResult> => {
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
            questionType: 'short_text',
            promptText: data.promptText,
            answerSlots: [
              {
                slotIndex: 1,
                slotLabel: data.slotLabel,
                expectedAnswer: data.expectedAnswer,
                answerFormat: data.answerFormat,
                fieldSize: data.fieldSize,
              },
            ],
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
      const body = await parseJsonBody<{ error?: unknown }>(
        res,
        'create question',
      )
      const message = typeof body?.error === 'string' ? body.error : null
      return { status: 'error', message }
    }
    const question = await parseJsonBody<Question>(res, 'create question')
    return question
      ? { status: 'ok', question }
      : { status: 'error', message: null }
  })
