import { useForm } from '@tanstack/react-form'
import { Loader2Icon } from 'lucide-react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'

import {
  hasCorrectOptionValidator,
  isCorrectValidator,
  optionLabelSchema,
  pointsSchema,
  positionSchema,
  promptSchema,
  renderAnswerFormatField,
  renderFieldSizeField,
  renderPointsField,
  renderPositionField,
  renderPromptField,
} from '@/components/questions/question-fields'
import type {
  AnswerFormat,
  FieldSize,
} from '@/components/questions/question-fields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { StatusPage } from '@/components/ui/status-page'
import { getQuestion } from '@/server/questions/get-question'
import type {
  QuestionAnswerSlot,
  QuestionDetail,
  QuestionOption,
} from '@/server/questions/get-question'
import { updateQuestion } from '@/server/questions/update-question'
import { getWorksheet } from '@/server/worksheets/get-worksheet'
import type { WorksheetResult } from '@/server/worksheets/get-worksheet'
import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute(
  '/_authenticated/worksheets/$worksheetId/questions/$questionId/edit',
)({
  head: () => ({ meta: [pageTitle('Worksheets')] }),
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

// Sorts the answer slots by slotIndex for display.
function sortedAnswerSlots(answerSlots: QuestionAnswerSlot[]) {
  return [...answerSlots].sort((a, b) => a.slotIndex - b.slotIndex)
}

// Sorts the options by position for display.
function sortedOptions(options: QuestionOption[]) {
  return [...options].sort((a, b) => a.position - b.position)
}

// The edit form of a question. The API updates the scalar fields,
// the answer slots, and the options. The slot and option counts stay
// unchanged, so the form renders the rows as fixed.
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

  // Text questions edit their answer slots. A choice question has
  // no slots, and the API rejects an answerSlots body for one.
  const hasSlots =
    question.questionType === 'short_text' ||
    question.questionType === 'multi_text'

  // A choice question edits its options in place: the body must list
  // every active option keyed by id. The count and the order stay
  // unchanged, so the rows are fixed. A single choice question uses
  // one radio group, a multiple choice question uses per-row
  // checkboxes.
  const hasOptions =
    question.questionType === 'single_choice' ||
    question.questionType === 'multiple_choice'

  const form = useForm({
    defaultValues: {
      promptText: question.promptText ?? '',
      points: question.points,
      position: question.position,
      slots: hasSlots
        ? sortedAnswerSlots(question.answerSlots).map((slot) => ({
            slotIndex: slot.slotIndex,
            slotLabel: slot.slotLabel ?? '',
            expectedAnswer: slot.expectedAnswer ?? '',
            answerFormat: slot.answerFormat,
            fieldSize: slot.fieldSize,
          }))
        : [],
      options: hasOptions
        ? sortedOptions(question.options).map((option) => ({
            id: option.id,
            label: option.label,
            isCorrect: option.isCorrect ?? false,
          }))
        : [],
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
            // The submit mapping sends the slotIndex the API keys the row on.
            // A choice question sends no answerSlots key at all.
            ...(hasSlots
              ? {
                  answerSlots: value.slots.map((slot) => ({
                    slotIndex: slot.slotIndex,
                    slotLabel: slot.slotLabel.trim() || null,
                    expectedAnswer: slot.expectedAnswer.trim() || null,
                    answerFormat: slot.answerFormat as AnswerFormat,
                    fieldSize: slot.fieldSize as FieldSize,
                  })),
                }
              : {}),
            // The submit mapping sends the option id the API keys the
            // row on. A text question sends no options key at all.
            ...(hasOptions
              ? {
                  options: value.options.map((option) => ({
                    id: option.id,
                    label: option.label.trim(),
                    isCorrect: option.isCorrect,
                  })),
                }
              : {}),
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
      {hasSlots ? (
        <form.Field name="slots" mode="array">
          {(slotsField) => (
            <div className="grid gap-2">
              {/* The rows are fixed: the API does not add or remove
              slots, so the key is the slot index. */}
              {slotsField.state.value.map((slot, index) => (
                <div
                  key={slot.slotIndex}
                  data-testid="answer-slot-row"
                  className="grid gap-2 rounded border p-3"
                >
                  <form.Field name={`slots[${index}].slotLabel`}>
                    {(field) => (
                      <div className="grid gap-2">
                        <Label htmlFor={`slot-${index}-label`}>
                          Answer label
                        </Label>
                        <Input
                          id={`slot-${index}-label`}
                          name={`slot-${index}-label`}
                          defaultValue={field.state.value}
                          onBlur={(event) => {
                            // A change before hydration never reaches
                            // the form state. The blur syncs the input
                            // value as a catch.
                            field.handleChange(event.target.value)
                            field.handleBlur()
                          }}
                          onChange={(event) =>
                            field.handleChange(event.target.value)
                          }
                        />
                      </div>
                    )}
                  </form.Field>
                  <form.Field name={`slots[${index}].expectedAnswer`}>
                    {(field) => (
                      <div className="grid gap-2">
                        <Label htmlFor={`slot-${index}-answer`}>
                          Expected answer
                        </Label>
                        <Input
                          id={`slot-${index}-answer`}
                          name={`slot-${index}-answer`}
                          defaultValue={field.state.value}
                          onBlur={(event) => {
                            field.handleChange(event.target.value)
                            field.handleBlur()
                          }}
                          onChange={(event) =>
                            field.handleChange(event.target.value)
                          }
                        />
                      </div>
                    )}
                  </form.Field>
                  <form.Field name={`slots[${index}].answerFormat`}>
                    {(field) =>
                      renderAnswerFormatField(
                        field,
                        `slot-${index}-answer-format`,
                      )
                    }
                  </form.Field>
                  <form.Field name={`slots[${index}].fieldSize`}>
                    {(field) =>
                      renderFieldSizeField(field, `slot-${index}-field-size`)
                    }
                  </form.Field>
                </div>
              ))}
            </div>
          )}
        </form.Field>
      ) : null}
      {hasOptions ? (
        <form.Field name="options" mode="array">
          {(optionsField) => {
            const options = optionsField.state.value
            return (
              <div className="grid gap-2">
                {/* The rows are fixed: the API updates the option rows
                in place and does not add, remove, or reorder them, so
                the key is the option id. */}
                {options.map((option, index) => (
                  <div
                    key={option.id}
                    data-testid="option-row"
                    className="grid gap-2 rounded border p-3"
                  >
                    <form.Field
                      name={`options[${index}].label`}
                      validators={{ onChange: optionLabelSchema }}
                    >
                      {(field) => {
                        const issue = field.state.meta.errors.at(0)
                        return (
                          <div className="grid gap-2">
                            <Label htmlFor={`option-${index}-label`}>
                              Option label
                            </Label>
                            <Input
                              id={`option-${index}-label`}
                              name={`option-${index}-label`}
                              defaultValue={field.state.value}
                              onBlur={(event) => {
                                field.handleChange(event.target.value)
                                field.handleBlur()
                              }}
                              onChange={(event) =>
                                field.handleChange(event.target.value)
                              }
                            />
                            {issue ? (
                              <p className="text-destructive text-sm">
                                {issue.message}
                              </p>
                            ) : null}
                          </div>
                        )
                      }}
                    </form.Field>
                    <div className="flex items-center gap-2">
                      {/* The Correct control follows the question type:
                      one radio group for single choice, one checkbox
                      per row for multiple choice. */}
                      <form.Field
                        name={`options[${index}].isCorrect`}
                        validators={{
                          onChange:
                            question.questionType === 'single_choice'
                              ? isCorrectValidator
                              : hasCorrectOptionValidator,
                          // The control writes update the option list
                          // of the array field, so a row change re-runs
                          // the count check too.
                          onChangeListenTo: ['options'],
                        }}
                      >
                        {(field) =>
                          question.questionType === 'single_choice' ? (
                            <input
                              id={`option-${index}-correct`}
                              name="single-choice-correct"
                              type="radio"
                              checked={field.state.value}
                              onBlur={() => field.handleBlur()}
                              onChange={() => {
                                // One write of the whole option list, read
                                // from the live form state. The render
                                // closure can be stale after a label
                                // fill, and a stale write would reset
                                // the labels. The per-row writes would
                                // run the count check mid-sequence and
                                // leave the stale "no correct option"
                                // error on the rows the write unchecks.
                                const current = form.getFieldValue('options')
                                form.setFieldValue(
                                  'options',
                                  current.map((_row, rowIndex) => ({
                                    ..._row,
                                    isCorrect: rowIndex === index,
                                  })),
                                )
                              }}
                            />
                          ) : (
                            <input
                              id={`option-${index}-correct`}
                              name={`option-${index}-correct`}
                              type="checkbox"
                              checked={field.state.value}
                              onBlur={() => field.handleBlur()}
                              onChange={(event) => {
                                // One write of the whole option list, read
                                // from the live form state. The write
                                // re-runs the count check of every row,
                                // so a stale "no correct option" error
                                // clears.
                                const current = form.getFieldValue('options')
                                form.setFieldValue(
                                  'options',
                                  current.map((row, rowIndex) =>
                                    rowIndex === index
                                      ? {
                                          ...row,
                                          isCorrect: event.target.checked,
                                        }
                                      : row,
                                  ),
                                )
                              }}
                            />
                          )
                        }
                      </form.Field>
                      <Label htmlFor={`option-${index}-correct`}>Correct</Label>
                    </div>
                  </div>
                ))}
                {/* One message for the whole radio group. A radio write
                sets or clears the error on every row, so the first row
                holds the group error. The edit rows are fixed, so that
                row always exists. */}
                <form.Subscribe
                  selector={(state) =>
                    state.fieldMeta['options[0].isCorrect']?.errors.at(0)
                  }
                >
                  {(correctIssue) =>
                    correctIssue ? (
                      <p className="text-destructive text-sm">{correctIssue}</p>
                    ) : null
                  }
                </form.Subscribe>
              </div>
            )
          }}
        </form.Field>
      ) : null}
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
      <StatusPage
        title="Worksheet not found"
        description="The worksheet does not exist, was deleted, or belongs to another user."
        status="not-found"
      />
    )
  }

  if (question.status === 'not-found') {
    return (
      <StatusPage
        title="Question not found"
        description="The question does not exist, was deleted, or belongs to another worksheet."
        status="not-found"
      >
        <BackToWorksheet worksheetId={worksheetId} worksheet={worksheet} />
      </StatusPage>
    )
  }

  if (question.status === 'error' || worksheet.status === 'error') {
    return (
      <StatusPage
        title="Edit question"
        description="Could not load the question. Try again."
        status="error"
      >
        <BackToWorksheet worksheetId={worksheetId} worksheet={worksheet} />
      </StatusPage>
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
      {/* All four question types have a form now. A multiple choice
      question edits the scalar fields only. */}
      <QuestionEditForm
        worksheetId={worksheetId}
        questionId={questionId}
        question={current}
      />
    </div>
  )
}
