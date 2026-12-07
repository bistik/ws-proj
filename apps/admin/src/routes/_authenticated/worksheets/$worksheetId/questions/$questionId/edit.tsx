import { useForm } from '@tanstack/react-form'
import { Loader2Icon } from 'lucide-react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'

import {
  pointsSchema,
  positionSchema,
  promptSchema,
  renderPointsField,
  renderPositionField,
  renderPromptField,
} from '#/components/questions/question-fields'
import { Button } from '#/components/ui/button'
import { getQuestion } from '#/server/questions/get-question'
import type { QuestionDetail } from '#/server/questions/get-question'
import { updateQuestion } from '#/server/questions/update-question'
import { getWorksheet } from '#/server/worksheets/get-worksheet'
import type { WorksheetResult } from '#/server/worksheets/get-worksheet'

export const Route = createFileRoute(
  '/_authenticated/worksheets/$worksheetId/questions/$questionId/edit',
)({
  loader: async ({ params }) => {
    // Both calls are independent. The worksheet title fills the
    // breadcrumb, the question fills the form.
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
  component: EditQuestion,
})

// The breadcrumb title and the form heading. The prompt text is the
// title. It falls back to the position when it is empty or null.
function questionTitle(promptText: string | null, position: number) {
  return promptText || `Question ${position}`
}

// The breadcrumb. The worksheet title links back to the worksheet
// page, the question link goes to the question view, and the
// question title is plain text.
function Breadcrumb({
  worksheetId,
  questionId,
  worksheetTitle,
  title,
}: {
  worksheetId: string
  questionId: string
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
      <Link
        to="/worksheets/$worksheetId/questions/$questionId"
        params={{ worksheetId, questionId }}
        className="hover:underline"
      >
        Question
      </Link>
      <span className="mx-2">/</span>
      <span>{title}</span>
    </nav>
  )
}

// The link back to the worksheet page. The worksheet title is the
// link text when the worksheet loaded, plain text otherwise.
function BackToWorksheet({
  worksheetId,
  worksheet,
}: {
  worksheetId: string
  worksheet: WorksheetResult
}) {
  return (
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
  )
}

// The edit form of a question. The API updates the scalar fields
// only, so the form sends position, promptText, and points.
function QuestionEditForm({
  worksheetId,
  questionId,
  question,
}: {
  worksheetId: string
  questionId: string
  question: QuestionDetail
}) {
  const navigate = useNavigate()

  const form = useForm({
    defaultValues: {
      promptText: question.promptText ?? '',
      points: question.points,
      position: question.position,
    },
    onSubmit: async ({ value }) => {
      try {
        const result = await updateQuestion({
          data: {
            worksheetId,
            questionId,
            promptText: value.promptText.trim(),
            points: value.points,
            position: value.position,
          },
        })
        if (result.status === 'error') {
          // The API message covers the causes a retry cannot fix,
          // like a duplicate position. Null shows the generic wording.
          toast.error(result.message ?? 'Save question failed. Try again.')
          return
        }
        toast.success('Question saved')
        // Waits for the navigation, so isSubmitting stays on until
        // the target page is live. No second update slips in.
        await navigate({
          to: '/worksheets/$worksheetId/questions/$questionId',
          params: { worksheetId, questionId },
        })
      } catch (error) {
        console.error('update question failed: the request threw', error)
        toast.error('Save question failed. Try again.')
      }
    },
  })

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        // A second submit in the same tick would start a concurrent
        // handleSubmit. TanStack Form does not support that, so block.
        if (form.state.isSubmitting) {
          return
        }
        void form.handleSubmit()
      }}
      className="mt-6 grid max-w-md gap-4"
    >
      <form.Field name="promptText" validators={{ onChange: promptSchema }}>
        {renderPromptField}
      </form.Field>
      <form.Field name="points" validators={{ onChange: pointsSchema }}>
        {renderPointsField}
      </form.Field>
      <form.Field name="position" validators={{ onChange: positionSchema }}>
        {renderPositionField}
      </form.Field>
      {/* form.Subscribe gives the submit state, so the page needs no
      local state for it. */}
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(isSubmitting) => (
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? (
              <Loader2Icon
                className="animate-spin"
                data-testid="save-question-spinner"
              />
            ) : null}
            Save
          </Button>
        )}
      </form.Subscribe>
    </form>
  )
}

function EditQuestion() {
  const { worksheetId, questionId } = Route.useParams()
  const { worksheet, question } = Route.useLoaderData()

  // The wording matches the question view page for the same input.
  if (worksheet.status === 'not-found') {
    return (
      <div className="p-8">
        <h1 className="text-4xl font-bold">Worksheet not found</h1>
        <p className="mt-2 text-sm text-neutral-500">
          The worksheet does not exist, was deleted, or belongs to another user.
        </p>
      </div>
    )
  }

  if (question.status === 'not-found') {
    return (
      <div className="p-8">
        <h1 className="text-4xl font-bold">Question not found</h1>
        <p className="mt-2 text-sm text-neutral-500">
          The question does not exist, was deleted, or belongs to another
          worksheet.
        </p>
        <BackToWorksheet worksheetId={worksheetId} worksheet={worksheet} />
      </div>
    )
  }

  if (question.status === 'error' || worksheet.status === 'error') {
    return (
      <div className="p-8">
        <h1 className="text-4xl font-bold">Edit question</h1>
        <p className="mt-2 text-sm text-destructive">
          Could not load the question. Try again.
        </p>
        <BackToWorksheet worksheetId={worksheetId} worksheet={worksheet} />
      </div>
    )
  }

  const current = question.question
  const title = questionTitle(current.promptText, current.position)

  return (
    <div className="p-8">
      <Breadcrumb
        worksheetId={worksheetId}
        questionId={questionId}
        worksheetTitle={worksheet.worksheet.title}
        title={title}
      />
      <h1 className="text-4xl font-bold">Edit question</h1>
      {current.questionType === 'short_text' ||
      current.questionType === 'multi_text' ? (
        <QuestionEditForm
          worksheetId={worksheetId}
          questionId={questionId}
          question={current}
        />
      ) : (
        <p className="mt-4 text-sm text-neutral-500">
          Editing this question type comes in a separate issue.
        </p>
      )}
    </div>
  )
}
