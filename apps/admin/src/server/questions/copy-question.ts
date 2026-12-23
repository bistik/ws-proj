import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'
import { parseJsonBody } from '@/lib/parse-json-body'

import type { QuestionDetail } from './get-question'

// The created question, owner view. See QuestionSchema in the API
// for the full shape.
type Question = {
  id: string
  worksheetId: string
  questionType: string
  position: number
  promptText: string | null
  points: number
}

// The outcome of one copy attempt. On failure, message holds the
// error text of the API when the body carries one. Null means the
// generic retry wording.
type CopyQuestionResult =
  | { status: 'ok'; question: Question }
  | { status: 'error'; message: string | null }

// Server only. Forwards the incoming cookie header to the API and
// creates a copy of one question at the end of the same worksheet.
// On error the result carries the API message when present.
export const copyQuestion = createServerFn({ method: 'POST' })
  .validator((input: { worksheetId: string; questionId: string }) => input)
  .handler(async ({ data }): Promise<CopyQuestionResult> => {
    const cookie = getRequest().headers.get('cookie')

    let sourceRes: Response
    try {
      sourceRes = await fetch(
        `${API_URL}/api/v1/worksheets/${encodeURIComponent(data.worksheetId)}/questions/${encodeURIComponent(data.questionId)}`,
        { headers: cookie ? { cookie } : {} },
      )
    } catch (error) {
      console.error('copy question failed: the source request threw', error)
      return { status: 'error', message: null }
    }
    if (!sourceRes.ok) {
      console.error(
        `copy question failed: the source request answered ${sourceRes.status} ${sourceRes.statusText}`,
      )
      const body = await parseJsonBody<{ error?: unknown }>(
        sourceRes,
        'copy question',
      )
      const message = typeof body?.error === 'string' ? body.error : null
      return { status: 'error', message }
    }
    const source = await parseJsonBody<QuestionDetail>(
      sourceRes,
      'copy question',
    )
    if (!source) {
      return { status: 'error', message: null }
    }

    // The body sets no position. The API appends the copy after the
    // largest active position of the worksheet.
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
            questionType: source.questionType,
            promptText:
              source.promptText == null ? null : `Copy of ${source.promptText}`,
            promptImageUrl: source.promptImageUrl,
            points: source.points,
            ...(source.options.length > 0
              ? {
                  options: source.options.map((option) => ({
                    label: option.label,
                    position: option.position,
                    isCorrect: option.isCorrect ?? false,
                  })),
                }
              : {}),
            ...(source.answerSlots.length > 0
              ? {
                  answerSlots: source.answerSlots.map((slot) => ({
                    slotIndex: slot.slotIndex,
                    slotLabel: slot.slotLabel,
                    expectedAnswer: slot.expectedAnswer ?? null,
                    answerFormat: slot.answerFormat,
                    fieldSize: slot.fieldSize,
                  })),
                }
              : {}),
          }),
        },
      )
    } catch (error) {
      console.error('copy question failed: the create request threw', error)
      return { status: 'error', message: null }
    }
    if (!res.ok) {
      console.error(
        `copy question failed: the create request answered ${res.status} ${res.statusText}`,
      )
      const body = await parseJsonBody<{ error?: unknown }>(
        res,
        'copy question',
      )
      const message = typeof body?.error === 'string' ? body.error : null
      return { status: 'error', message }
    }
    const question = await parseJsonBody<Question>(res, 'copy question')
    return question
      ? { status: 'ok', question }
      : { status: 'error', message: null }
  })
