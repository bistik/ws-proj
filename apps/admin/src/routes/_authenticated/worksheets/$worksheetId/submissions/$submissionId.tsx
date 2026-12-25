import { Link, createFileRoute } from '@tanstack/react-router'

import { StatusPage } from '@/components/ui/status-page'
import { isoDatePrefix } from '@/lib/date'
import { pageTitle } from '@/lib/page-title'
import { listQuestions } from '@/server/questions/list-questions'
import type { Question } from '@/server/questions/create-short-text-question'
import { getSubmissionResult } from '@/server/submissions/get-submission-result'
import type { SubmissionResultQuestion } from '@/server/submissions/get-submission-result'
import { getWorksheet } from '@/server/worksheets/get-worksheet'

export const Route = createFileRoute(
  '/_authenticated/worksheets/$worksheetId/submissions/$submissionId',
)({
  head: () => ({ meta: [pageTitle('Submissions')] }),
  loader: async ({ params }) => {
    const worksheet = await getWorksheet({
      data: { worksheetId: params.worksheetId },
    })
    // An unknown or foreign worksheet shows the not-found state, so
    // the submission and question calls are not needed for it.
    if (worksheet.status !== 'ok') {
      return { worksheet, result: null, questions: null }
    }
    // The result view and the question list are independent. The
    // question list adds the owner labels and expected answers.
    const [result, questions] = await Promise.all([
      getSubmissionResult({
        data: {
          worksheetId: params.worksheetId,
          submissionId: params.submissionId,
        },
      }),
      listQuestions({ data: { worksheetId: params.worksheetId } }),
    ])
    return { worksheet, result, questions }
  },
  component: SubmissionDetail,
})

// The question type label. The API value uses underscores.
function questionTypeLabel(questionType: string) {
  return questionType.replaceAll('_', ' ')
}

// The status label. The API value uses underscores.
function statusLabel(status: string) {
  return status.replaceAll('_', ' ')
}

// The result label of one question row.
function resultLabel(isCorrect: boolean | null) {
  if (isCorrect === true) return 'Correct'
  if (isCorrect === false) return 'Wrong'
  return 'Not answered or not graded'
}

// True for a choice question.
function isChoiceQuestion(questionType: string) {
  return questionType === 'single_choice' || questionType === 'multiple_choice'
}

// The learner answer of one question row. Choice questions show the
// labels of the selected options from the question owner view. Text
// questions show each saved answer text.
function learnerAnswer(
  question: SubmissionResultQuestion,
  joined: Question | undefined,
) {
  if (isChoiceQuestion(question.questionType)) {
    const labels = question.selectedOptionIds
      .map((id) => joined?.options.find((option) => option.id === id)?.label)
      .filter((label): label is string => label != null)
    return labels.length === 0 ? '-' : labels.join(', ')
  }
  const answers = question.answers
    .map((answer) => answer.answerText)
    .filter((text) => text.length > 0)
  return answers.length === 0 ? '-' : answers.join(', ')
}

// The expected answer of one question row from the question owner view.
// A soft-deleted or missing question has no joined expected answer.
function expectedAnswer(
  question: SubmissionResultQuestion,
  joined: Question | undefined,
) {
  if (!joined) return '-'
  if (isChoiceQuestion(question.questionType)) {
    const labels = joined.options
      .filter((option) => option.isCorrect === true)
      .sort((a, b) => a.position - b.position)
      .map((option) => option.label)
    return labels.length === 0 ? '-' : labels.join(', ')
  }
  const expected = joined.answerSlots
    .filter((slot) => slot.expectedAnswer != null)
    .sort((a, b) => a.slotIndex - b.slotIndex)
    .map((slot) => slot.expectedAnswer)
  return expected.length === 0 ? '-' : expected.join(', ')
}

function SubmissionDetail() {
  const { worksheetId } = Route.useParams()
  const { worksheet, result, questions } = Route.useLoaderData()

  if (worksheet.status === 'not-found') {
    return (
      <StatusPage
        title="Worksheet not found"
        description="The worksheet does not exist, was deleted, or belongs to another user."
        status="not-found"
      >
        <Link to="/submissions" className="mt-2 inline-block text-sm underline">
          Back to submissions
        </Link>
      </StatusPage>
    )
  }

  if (worksheet.status === 'error') {
    return (
      <StatusPage
        title="Submission"
        description="Could not load the submission. Try again."
        status="error"
      >
        <Link to="/submissions" className="mt-2 inline-block text-sm underline">
          Back to submissions
        </Link>
      </StatusPage>
    )
  }

  if (result == null || result.status === 'not-found') {
    return (
      <StatusPage
        title="Submission not found"
        description="The submission does not exist, was deleted, or belongs to another worksheet or user."
        status="not-found"
      >
        <Link
          to="/worksheets/$worksheetId/submissions"
          params={{ worksheetId }}
          className="mt-2 inline-block text-sm underline"
        >
          Back to submissions
        </Link>
      </StatusPage>
    )
  }

  if (result.status === 'error') {
    return (
      <StatusPage
        title="Submission"
        description="Could not load the submission. Try again."
        status="error"
      >
        <Link
          to="/worksheets/$worksheetId/submissions"
          params={{ worksheetId }}
          className="mt-2 inline-block text-sm underline"
        >
          Back to submissions
        </Link>
      </StatusPage>
    )
  }

  const view = result.result
  // A failed question list leaves the result data visible without the
  // joined labels and expected answers.
  const questionById = new Map<string, Question>()
  if (questions.status === 'ok') {
    for (const question of questions.questions) {
      questionById.set(question.id, question)
    }
  }

  const wrongCount = view.questions.filter(
    (question) => question.isCorrect === false,
  ).length
  const notAnsweredCount = view.questions.filter(
    (question) => question.isCorrect === null,
  ).length

  return (
    <div className="p-8">
      <div className="mb-6">
        <h1 className="text-4xl font-bold">{worksheet.worksheet.title}</h1>
        <p className="mt-2 text-sm text-neutral-600">
          Status: {statusLabel(view.status)}
        </p>
        <p className="text-sm text-neutral-600">
          Submitted:{' '}
          {view.submittedAt == null ? '-' : isoDatePrefix(view.submittedAt)}
        </p>
        <p className="text-sm text-neutral-600">
          Graded: {view.gradedAt == null ? '-' : isoDatePrefix(view.gradedAt)}
        </p>
        <Link
          to="/worksheets/$worksheetId/submissions"
          params={{ worksheetId }}
          className="mt-2 inline-block text-sm underline"
        >
          Back to submissions
        </Link>
      </div>
      <div className="mb-6 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        <p>Correct: {view.correctCount} </p>
        <p>Wrong: {wrongCount} </p>
        <p>Not answered or not graded: {notAnsweredCount} </p>
        <p>Total: {view.questionCount} </p>
      </div>
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="border-b px-4 py-2">Position</th>
            <th className="border-b px-4 py-2">Type</th>
            <th className="border-b px-4 py-2">Prompt</th>
            <th className="border-b px-4 py-2">Learner answer</th>
            <th className="border-b px-4 py-2">Expected answer</th>
            <th className="border-b px-4 py-2">Result</th>
          </tr>
        </thead>
        <tbody>
          {view.questions.map((question) => {
            const joined = questionById.get(question.questionId)
            return (
              <tr key={question.questionId} className="border-b">
                <td className="px-4 py-2">{question.position}</td>
                <td className="px-4 py-2">
                  {questionTypeLabel(question.questionType)}
                </td>
                <td className="px-4 py-2">
                  <div>{question.promptText ?? 'Untitled question'}</div>
                  {question.promptImageUrl ? (
                    <img
                      src={question.promptImageUrl}
                      alt="Prompt image"
                      className="mt-2 max-h-32 rounded border"
                    />
                  ) : null}
                </td>
                <td className="px-4 py-2">{learnerAnswer(question, joined)}</td>
                <td className="px-4 py-2">
                  {expectedAnswer(question, joined)}
                </td>
                <td className="px-4 py-2">{resultLabel(question.isCorrect)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
