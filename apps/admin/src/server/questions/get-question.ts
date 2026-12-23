import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

// One option of a choice question. The owner view contains isCorrect.
// isCorrect is absent when the field is not set.
export type QuestionOption = {
  id: string
  label: string
  position: number
  isCorrect?: boolean
}

// One answer slot of a text question. The owner view contains
// expectedAnswer. expectedAnswer is absent when the field is not set,
// and null when the slot has no expected answer.
export type QuestionAnswerSlot = {
  id: string
  slotIndex: number
  slotLabel: string | null
  expectedAnswer?: string | null
  answerFormat: 'text' | 'number'
  fieldSize: 'small' | 'medium' | 'large'
}

// One question, owner view. See QuestionSchema in the API for the
// full shape.
export type QuestionDetail = {
  id: string
  worksheetId: string
  position: number
  questionType: string
  promptText: string | null
  promptImageUrl: string | null
  points: number
  options: QuestionOption[]
  answerSlots: QuestionAnswerSlot[]
}

// The result of one question fetch. Not-found covers a question
// that is unknown, soft-deleted, or outside the worksheet. Error
// covers every other API failure.
export type QuestionResult =
  | { status: 'ok'; question: QuestionDetail }
  | { status: 'not-found' }
  | { status: 'error' }

// Server only. Fetches one question of one worksheet. Forwards the
// incoming cookie header to the API.
export const getQuestion = createServerFn({ method: 'GET' })
  .validator((input: { worksheetId: string; questionId: string }) => input)
  .handler(async ({ data }) => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/worksheets/${encodeURIComponent(data.worksheetId)}/questions/${encodeURIComponent(data.questionId)}`,
        { headers: cookie ? { cookie } : {} },
      )
    } catch (error) {
      console.error('get question failed: the API request threw', error)
      return { status: 'error' }
    }
    if (res.status === 404) {
      return { status: 'not-found' }
    }
    if (!res.ok) {
      console.error(
        `get question failed: the API answered ${res.status} ${res.statusText}`,
      )
      return { status: 'error' }
    }
    try {
      const question = (await res.json()) as QuestionDetail
      return { status: 'ok', question }
    } catch (error) {
      console.error(
        'get question failed: the response body was not JSON',
        error,
      )
      return { status: 'error' }
    }
  })
