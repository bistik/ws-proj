import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

// One text answer row in the result view.
export type SubmissionResultAnswer = {
  slotId: string
  answerText: string
  isSlotCorrect: boolean | null
}

// One question row in the result view.
export type SubmissionResultQuestion = {
  questionId: string
  position: number
  questionType: string
  promptText: string | null
  promptImageUrl: string | null
  selectedOptionIds: string[]
  selectedOptions: Array<{ id: string; label: string }>
  answers: SubmissionResultAnswer[]
  isCorrect: boolean | null
}

// The result view of one submission.
export type SubmissionResult = {
  id: string
  worksheetId: string
  userId: string
  status: string
  createdAt: string
  updatedAt: string
  submittedAt: string | null
  gradedAt: string | null
  correctCount: number
  questionCount: number
  questions: SubmissionResultQuestion[]
}

// The outcome of one result view fetch.
export type GetSubmissionResultOutcome =
  | { status: 'ok'; result: SubmissionResult }
  | { status: 'not-found' }
  | { status: 'error' }

// Server only. Fetches the result view of one submission. Forwards the
// incoming cookie header to the API.
export const getSubmissionResult = createServerFn({ method: 'GET' })
  .validator((input: { worksheetId: string; submissionId: string }) => input)
  .handler(async ({ data }): Promise<GetSubmissionResultOutcome> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/worksheets/${encodeURIComponent(data.worksheetId)}/submissions/${encodeURIComponent(data.submissionId)}`,
        { headers: cookie ? { cookie } : {} },
      )
    } catch (error) {
      console.error(
        'get submission result failed: the API request threw',
        error,
      )
      return { status: 'error' }
    }
    if (res.status === 404) {
      return { status: 'not-found' }
    }
    if (!res.ok) {
      console.error(
        `get submission result failed: the API answered ${res.status} ${res.statusText}`,
      )
      return { status: 'error' }
    }
    try {
      const result = (await res.json()) as SubmissionResult
      return { status: 'ok', result }
    } catch (error) {
      console.error(
        'get submission result failed: the response body was not JSON',
        error,
      )
      return { status: 'error' }
    }
  })
