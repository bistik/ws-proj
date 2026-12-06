import { Link, createFileRoute } from '@tanstack/react-router'

import { getWorksheet } from '#/server/worksheets/get-worksheet'
import { getQuestion } from '#/server/questions/get-question'
import type {
  QuestionAnswerSlot,
  QuestionOption,
} from '#/server/questions/get-question'

export const Route = createFileRoute(
  '/_authenticated/worksheets/$worksheetId/questions/$questionId',
)({
  loader: async ({ params }) => {
    // Both calls are independent. The worksheet title fills the
    // breadcrumb, the question fills the page.
    const [worksheet, question] = await Promise.all([
      getWorksheet({ data: { worksheetId: params.worksheetId } }),
      getQuestion({
        data: {
          worksheetId: params.worksheetId,
          questionId: params.questionId,
        },
      }),
    ])
    return { worksheet, question }
  },
  component: QuestionView,
})

// The breadcrumb title and the page heading. The prompt text is the
// title. It falls back to the position when it is empty or null.
function questionTitle(promptText: string | null, position: number) {
  return promptText || `Question ${position}`
}

// Sorts the options by position for display. The API does not
// guarantee the order.
function sortedOptions(options: QuestionOption[]) {
  return [...options].sort((a, b) => a.position - b.position)
}

// Sorts the answer slots by slotIndex for display.
function sortedAnswerSlots(answerSlots: QuestionAnswerSlot[]) {
  return [...answerSlots].sort((a, b) => a.slotIndex - b.slotIndex)
}

// The breadcrumb. The worksheet title is the link back to the
// worksheet page, the question title is plain text.
function Breadcrumb({
  worksheetId,
  worksheetTitle,
  title,
}: {
  worksheetId: string
  worksheetTitle: string
  title: string
}) {
  return (
    <nav aria-label="Breadcrumb" className="mb-4 text-sm text-neutral-500">
      <Link
        to="/worksheets/$worksheetId"
        params={{ worksheetId }}
        className="hover:underline"
      >
        {worksheetTitle}
      </Link>
      <span className="mx-2">/</span>
      <span>{title}</span>
    </nav>
  )
}

// One option row. The Correct mark appears for the correct options
// of the owner view.
function OptionItem({ option }: { option: QuestionOption }) {
  return (
    <li className="py-1">
      {option.label}
      {option.isCorrect ? (
        <span className="ml-2 font-medium text-green-700">Correct</span>
      ) : null}
    </li>
  )
}

// One answer slot row. The slot label falls back to the slot index.
function AnswerSlotItem({ slot }: { slot: QuestionAnswerSlot }) {
  return (
    <li className="py-1">
      {slot.slotLabel ?? `Slot ${slot.slotIndex}`}
      <span className="ml-2 text-neutral-500">
        Expected answer: {slot.expectedAnswer ?? 'none'}
      </span>
    </li>
  )
}

function QuestionView() {
  const { worksheetId } = Route.useParams()
  const { worksheet, question } = Route.useLoaderData()

  if (question.status === 'not-found') {
    return (
      <div className="p-8">
        <h1 className="text-4xl font-bold">Question not found</h1>
        <p className="mt-2 text-sm text-neutral-500">
          The question does not exist, was deleted, or belongs to another
          worksheet.
        </p>
        <p className="mt-4">
          <Link
            to="/worksheets/$worksheetId"
            params={{ worksheetId }}
            className="text-sm font-medium underline"
          >
            {worksheet.status === 'ok'
              ? worksheet.worksheet.title
              : 'Back to worksheet'}
          </Link>
        </p>
      </div>
    )
  }

  if (question.status === 'error' || worksheet.status !== 'ok') {
    return (
      <div className="p-8">
        <h1 className="text-4xl font-bold">Question</h1>
        <p className="mt-2 text-sm text-destructive">
          Could not load the question. Try again.
        </p>
        <p className="mt-4">
          <Link
            to="/worksheets/$worksheetId"
            params={{ worksheetId }}
            className="text-sm font-medium underline"
          >
            {worksheet.status === 'ok'
              ? worksheet.worksheet.title
              : 'Back to worksheet'}
          </Link>
        </p>
      </div>
    )
  }

  const current = question.question
  const title = questionTitle(current.promptText, current.position)
  const isChoice =
    current.questionType === 'single_choice' ||
    current.questionType === 'multiple_choice'

  return (
    <div className="p-8">
      <Breadcrumb
        worksheetId={worksheetId}
        worksheetTitle={worksheet.worksheet.title}
        title={title}
      />
      <h1 className="text-4xl font-bold">{title}</h1>
      <p className="mt-2 text-sm text-neutral-500">{current.points} points</p>
      {current.promptImageUrl ? (
        <img
          src={current.promptImageUrl}
          alt="Prompt image"
          className="mt-4 max-w-xl rounded border"
        />
      ) : null}
      {isChoice ? (
        <ol aria-label="Options" className="mt-6 list-decimal pl-6">
          {sortedOptions(current.options).map((option) => (
            <OptionItem key={option.id} option={option} />
          ))}
        </ol>
      ) : (
        <ol aria-label="Answer slots" className="mt-6 list-decimal pl-6">
          {sortedAnswerSlots(current.answerSlots).map((slot) => (
            <AnswerSlotItem key={slot.id} slot={slot} />
          ))}
        </ol>
      )}
    </div>
  )
}
