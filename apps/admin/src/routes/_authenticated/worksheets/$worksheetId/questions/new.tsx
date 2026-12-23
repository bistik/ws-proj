import { useForm } from '@tanstack/react-form'
import { Loader2Icon } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { createFileRoute, useNavigate } from '@tanstack/react-router'

import {
  hasCorrectOptionValidator,
  isCorrectValidator,
  optionLabelSchema,
  pointsSchema,
  promptSchema,
  renderAnswerFormatField,
  renderFieldSizeField,
  renderPointsField,
  renderPromptField,
} from '@/components/questions/question-fields'
import type {
  AnswerFormat,
  FieldSize,
} from '@/components/questions/question-fields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createMultiTextQuestion } from '@/server/questions/create-multi-text-question'
import { createMultipleChoiceQuestion } from '@/server/questions/create-multiple-choice-question'
import { createShortTextQuestion } from '@/server/questions/create-short-text-question'
import { createSingleChoiceQuestion } from '@/server/questions/create-single-choice-question'
import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute(
  '/_authenticated/worksheets/$worksheetId/questions/new',
)({
  head: () => ({ meta: [pageTitle('Worksheets')] }),
  component: NewQuestion,
})

// The four question type tabs, in display order. Each tab holds
// its own form below.
const TABS = [
  { id: 'short-text', label: 'Short text' },
  { id: 'multi-text', label: 'Multi text' },
  { id: 'single-choice', label: 'Single choice' },
  { id: 'multiple-choice', label: 'Multiple choice' },
] as const

type TabId = (typeof TABS)[number]['id']

// The tab bar, like the ARIA tab pattern: one tab button per
// question type, aria-selected on the active one.
function TabBar({
  active,
  onSelect,
}: {
  active: TabId
  onSelect: (tab: TabId) => void
}) {
  return (
    <div role="tablist" className="mb-4 flex gap-1 border-b">
      {TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={tab.id === active}
          onClick={() => onSelect(tab.id)}
          className={
            tab.id === active
              ? '-mb-px border-b-2 border-neutral-900 px-3 py-2 text-sm font-medium'
              : '-mb-px px-3 py-2 text-sm text-neutral-500 hover:text-neutral-900'
          }
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

// The form of the short text tab. It sends one answer slot: the
// label and the expected answer are optional.
function ShortTextForm({ worksheetId }: { worksheetId: string }) {
  const navigate = useNavigate()

  const form = useForm({
    defaultValues: {
      promptText: '',
      points: 1,
      slotLabel: '',
      expectedAnswer: '',
      answerFormat: 'text',
      fieldSize: 'medium',
    },
    onSubmit: async ({ value }) => {
      try {
        const result = await createShortTextQuestion({
          data: {
            worksheetId,
            promptText: value.promptText.trim(),
            points: value.points,
            slotLabel: value.slotLabel.trim() || null,
            expectedAnswer: value.expectedAnswer.trim() || null,
            answerFormat: value.answerFormat as AnswerFormat,
            fieldSize: value.fieldSize as FieldSize,
          },
        })
        if (result.status === 'error') {
          // The API message covers the causes a retry cannot fix,
          // like a published worksheet. Null shows the generic
          // wording.
          toast.error(result.message ?? 'Add question failed. Try again.')
          return
        }
        toast.success('Question created')
        // Waits for the navigation, so isSubmitting stays on until
        // the target page is live. No second create slips in.
        await navigate({
          to: '/worksheets/$worksheetId',
          params: { worksheetId },
        })
      } catch (error) {
        console.error('create question failed: the request threw', error)
        toast.error('Add question failed. Try again.')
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
      className="grid max-w-md gap-4"
    >
      <form.Field name="promptText" validators={{ onChange: promptSchema }}>
        {renderPromptField}
      </form.Field>
      <form.Field name="points" validators={{ onChange: pointsSchema }}>
        {renderPointsField}
      </form.Field>
      <form.Field name="slotLabel">
        {(field) => (
          <div className="grid gap-2">
            <Label htmlFor="slot-label">Answer label</Label>
            <Input
              id="slot-label"
              name="slot-label"
              onChange={(event) => field.handleChange(event.target.value)}
            />
          </div>
        )}
      </form.Field>
      <form.Field name="expectedAnswer">
        {(field) => (
          <div className="grid gap-2">
            <Label htmlFor="expected-answer">Expected answer</Label>
            <Input
              id="expected-answer"
              name="expected-answer"
              onChange={(event) => field.handleChange(event.target.value)}
            />
          </div>
        )}
      </form.Field>
      <form.Field name="answerFormat">
        {(field) => renderAnswerFormatField(field, 'answer-format')}
      </form.Field>
      <form.Field name="fieldSize">
        {(field) => renderFieldSizeField(field, 'field-size')}
      </form.Field>
      {/* form.Subscribe gives the submit state, so the page needs no
      local state for it. */}
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(isSubmitting) => (
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? (
              <Loader2Icon
                className="animate-spin"
                data-testid="add-question-spinner"
              />
            ) : null}
            Add question
          </Button>
        )}
      </form.Subscribe>
    </form>
  )
}

// The multi text tab holds at most ten answer slots. Issue 35
// changed the first requirement of twenty slots to ten.
const MAX_MULTI_TEXT_SLOTS = 10

// The initial slot of the form. The id is the stable React key of
// the row. It is constant, because TanStack Form resets the values
// to defaultValues while the form is untouched, so rows would remount.
const INITIAL_SLOT = {
  id: 'initial',
  slotLabel: '',
  expectedAnswer: '',
  answerFormat: 'text',
  fieldSize: 'medium',
}

// The form of the multi text tab. It sends one answer slot per text
// field of the learner form, numbered in display order.
function MultiTextForm({ worksheetId }: { worksheetId: string }) {
  const navigate = useNavigate()

  const form = useForm({
    defaultValues: {
      promptText: '',
      points: 1,
      slots: [{ ...INITIAL_SLOT }],
    },
    onSubmit: async ({ value }) => {
      try {
        const result = await createMultiTextQuestion({
          data: {
            worksheetId,
            promptText: value.promptText.trim(),
            points: value.points,
            // The id is only a React key for the rows. The submit
            // mapping strips it from the request.
            answerSlots: value.slots.map((slot) => ({
              slotLabel: slot.slotLabel.trim() || null,
              expectedAnswer: slot.expectedAnswer.trim() || null,
              answerFormat: slot.answerFormat as AnswerFormat,
              fieldSize: slot.fieldSize as FieldSize,
            })),
          },
        })
        if (result.status === 'error') {
          // The API message covers the causes a retry cannot fix,
          // like a published worksheet. Null shows the generic
          // wording.
          toast.error(result.message ?? 'Add question failed. Try again.')
          return
        }
        toast.success('Question created')
        // Waits for the navigation, so isSubmitting stays on until
        // the target page is live. No second create slips in.
        await navigate({
          to: '/worksheets/$worksheetId',
          params: { worksheetId },
        })
      } catch (error) {
        console.error('create question failed: the request threw', error)
        toast.error('Add question failed. Try again.')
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
      className="grid max-w-md gap-4"
    >
      <form.Field name="promptText" validators={{ onChange: promptSchema }}>
        {renderPromptField}
      </form.Field>
      <form.Field name="points" validators={{ onChange: pointsSchema }}>
        {renderPointsField}
      </form.Field>
      <form.Field name="slots" mode="array">
        {(slotsField) => {
          const slots = slotsField.state.value
          return (
            <div className="grid gap-2">
              {/* The key is the stable slot id, not the index. A
              remove of a row before the last would otherwise leave
              the DOM rows out of sync with the form state. */}
              {slots.map((slot, index) => (
                <div
                  key={slot.id}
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
                  <form.Field name={`slots[${index}].expectedAnswer`}>
                    {(field) => (
                      <div className="grid gap-2">
                        <Label htmlFor={`slot-${index}-answer`}>
                          Expected answer
                        </Label>
                        <Input
                          id={`slot-${index}-answer`}
                          name={`slot-${index}-answer`}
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
                  <Button
                    type="button"
                    variant="outline"
                    disabled={slots.length <= 1}
                    onClick={() => slotsField.removeValue(index)}
                  >
                    Remove
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                disabled={slots.length >= MAX_MULTI_TEXT_SLOTS}
                onClick={() =>
                  slotsField.pushValue({
                    id: crypto.randomUUID(),
                    slotLabel: '',
                    expectedAnswer: '',
                    answerFormat: 'text',
                    fieldSize: 'medium',
                  })
                }
              >
                Add slot
              </Button>
            </div>
          )
        }}
      </form.Field>
      {/* form.Subscribe gives the submit state, so the page needs no
      local state for it. */}
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(isSubmitting) => (
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? (
              <Loader2Icon
                className="animate-spin"
                data-testid="add-question-spinner"
              />
            ) : null}
            Add question
          </Button>
        )}
      </form.Subscribe>
    </form>
  )
}

// The single choice tab holds at least two and at most twenty
// options. The API allows one option; the form is stricter.
const MIN_SINGLE_CHOICE_OPTIONS = 2
const MAX_SINGLE_CHOICE_OPTIONS = 20

// The initial options of the choice forms. The id is the stable
// React key of the row. It is constant, because TanStack Form
// resets the values to defaultValues while the form is untouched,
// so rows would remount.
const INITIAL_OPTIONS = [
  { id: 'initial-1', label: '', isCorrect: false },
  { id: 'initial-2', label: '', isCorrect: false },
]

// The form of the single choice tab. The learner picks exactly one
// option, so the Correct radios act as one group.
function SingleChoiceForm({ worksheetId }: { worksheetId: string }) {
  const navigate = useNavigate()

  const form = useForm({
    defaultValues: {
      promptText: '',
      points: 1,
      options: INITIAL_OPTIONS.map((option) => ({ ...option })),
    },
    onSubmit: async ({ value }) => {
      try {
        const result = await createSingleChoiceQuestion({
          data: {
            worksheetId,
            promptText: value.promptText.trim(),
            points: value.points,
            // The id is only a React key for the rows. The submit
            // mapping strips it from the request.
            options: value.options.map((option) => ({
              label: option.label.trim(),
              isCorrect: option.isCorrect,
            })),
          },
        })
        if (result.status === 'error') {
          // The API message covers the causes a retry cannot fix,
          // like a published worksheet. Null shows the generic
          // wording.
          toast.error(result.message ?? 'Add question failed. Try again.')
          return
        }
        toast.success('Question created')
        // Waits for the navigation, so isSubmitting stays on until
        // the target page is live. No second create slips in.
        await navigate({
          to: '/worksheets/$worksheetId',
          params: { worksheetId },
        })
      } catch (error) {
        console.error('create question failed: the request threw', error)
        toast.error('Add question failed. Try again.')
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
      className="grid max-w-md gap-4"
    >
      <form.Field name="promptText" validators={{ onChange: promptSchema }}>
        {renderPromptField}
      </form.Field>
      <form.Field name="points" validators={{ onChange: pointsSchema }}>
        {renderPointsField}
      </form.Field>
      <form.Field name="options" mode="array">
        {(optionsField) => {
          const options = optionsField.state.value
          return (
            <div className="grid gap-2">
              {/* The key is the stable option id, not the index. A
              remove of a row before the last would otherwise leave
              the DOM rows out of sync with the form state. */}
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
                    {/* One radio per row, one name for all rows, so
                    the browser treats them as one group. The change
                    writes every row, so the other radios clear and
                    exactly one option stays correct. The write goes
                    through the form, because the array field state
                    does not re-render on nested changes. */}
                    <form.Field
                      name={`options[${index}].isCorrect`}
                      validators={{
                        onChange: isCorrectValidator,
                        // The radio writes update the option list of
                        // the array field, so a row change re-runs the
                        // count check too.
                        onChangeListenTo: ['options'],
                      }}
                    >
                      {(field) => (
                        <input
                          id={`option-${index}-correct`}
                          name="single-choice-correct"
                          type="radio"
                          checked={field.state.value}
                          onBlur={() => field.handleBlur()}
                          onChange={() => {
                            options.forEach((_row, rowIndex) => {
                              form.setFieldValue(
                                `options[${rowIndex}].isCorrect`,
                                rowIndex === index,
                              )
                            })
                          }}
                        />
                      )}
                    </form.Field>
                    <Label htmlFor={`option-${index}-correct`}>Correct</Label>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={options.length <= MIN_SINGLE_CHOICE_OPTIONS}
                    onClick={() => optionsField.removeValue(index)}
                  >
                    Remove
                  </Button>
                </div>
              ))}
              {/* One message for the whole radio group. A radio write
              sets or clears the error on every row, so the first row
              holds the group error. The form keeps at least two
              options, so that row always exists. */}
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
              <Button
                type="button"
                variant="outline"
                disabled={options.length >= MAX_SINGLE_CHOICE_OPTIONS}
                onClick={() =>
                  optionsField.pushValue({
                    id: crypto.randomUUID(),
                    label: '',
                    isCorrect: false,
                  })
                }
              >
                Add option
              </Button>
            </div>
          )
        }}
      </form.Field>
      {/* form.Subscribe gives the submit state, so the page needs no
      local state for it. */}
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(isSubmitting) => (
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? (
              <Loader2Icon
                className="animate-spin"
                data-testid="add-question-spinner"
              />
            ) : null}
            Add question
          </Button>
        )}
      </form.Subscribe>
    </form>
  )
}

// The multiple choice tab holds at least two and at most twenty
// options. The API allows one option; the form is stricter.
const MIN_MULTIPLE_CHOICE_OPTIONS = 2
const MAX_MULTIPLE_CHOICE_OPTIONS = 20

// The form of the multiple choice tab. The learner picks one or
// more options, so each row holds an independent Correct checkbox.
function MultipleChoiceForm({ worksheetId }: { worksheetId: string }) {
  const navigate = useNavigate()

  const form = useForm({
    defaultValues: {
      promptText: '',
      points: 1,
      options: INITIAL_OPTIONS.map((option) => ({ ...option })),
    },
    onSubmit: async ({ value }) => {
      try {
        const result = await createMultipleChoiceQuestion({
          data: {
            worksheetId,
            promptText: value.promptText.trim(),
            points: value.points,
            // The id is only a React key for the rows. The submit
            // mapping strips it from the request.
            options: value.options.map((option) => ({
              label: option.label.trim(),
              isCorrect: option.isCorrect,
            })),
          },
        })
        if (result.status === 'error') {
          // The API message covers the causes a retry cannot fix,
          // like a published worksheet. Null shows the generic
          // wording.
          toast.error(result.message ?? 'Add question failed. Try again.')
          return
        }
        toast.success('Question created')
        // Waits for the navigation, so isSubmitting stays on until
        // the target page is live. No second create slips in.
        await navigate({
          to: '/worksheets/$worksheetId',
          params: { worksheetId },
        })
      } catch (error) {
        console.error('create question failed: the request threw', error)
        toast.error('Add question failed. Try again.')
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
      className="grid max-w-md gap-4"
    >
      <form.Field name="promptText" validators={{ onChange: promptSchema }}>
        {renderPromptField}
      </form.Field>
      <form.Field name="points" validators={{ onChange: pointsSchema }}>
        {renderPointsField}
      </form.Field>
      <form.Field name="options" mode="array">
        {(optionsField) => {
          const options = optionsField.state.value
          return (
            <div className="grid gap-2">
              {/* The key is the stable option id, not the index. A
              remove of a row before the last would otherwise leave
              the DOM rows out of sync with the form state. */}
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
                    {/* One checkbox per row. The change writes only the
                    clicked row. The write goes through the form, because
                    the array field state does not re-render on changes. */}
                    <form.Field
                      name={`options[${index}].isCorrect`}
                      validators={{
                        onChange: hasCorrectOptionValidator,
                        // The checkbox writes update the option list
                        // of the array field, so a row change re-runs
                        // the count check too.
                        onChangeListenTo: ['options'],
                      }}
                    >
                      {(field) => (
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
                      )}
                    </form.Field>
                    <Label htmlFor={`option-${index}-correct`}>Correct</Label>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={options.length <= MIN_MULTIPLE_CHOICE_OPTIONS}
                    onClick={() => optionsField.removeValue(index)}
                  >
                    Remove
                  </Button>
                </div>
              ))}
              {/* One message for the whole checkbox group. A write
              sets or clears the error on every row, so the first row
              holds the group error. That row always exists. */}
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
              <Button
                type="button"
                variant="outline"
                disabled={options.length >= MAX_MULTIPLE_CHOICE_OPTIONS}
                onClick={() =>
                  optionsField.pushValue({
                    id: crypto.randomUUID(),
                    label: '',
                    isCorrect: false,
                  })
                }
              >
                Add option
              </Button>
            </div>
          )
        }}
      </form.Field>
      {/* form.Subscribe gives the submit state, so the page needs no
      local state for it. */}
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(isSubmitting) => (
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? (
              <Loader2Icon
                className="animate-spin"
                data-testid="add-question-spinner"
              />
            ) : null}
            Add question
          </Button>
        )}
      </form.Subscribe>
    </form>
  )
}

function NewQuestion() {
  const { worksheetId } = Route.useParams()
  const [activeTab, setActiveTab] = useState<TabId>('short-text')

  return (
    <div className="p-8">
      <h1 className="mb-4 text-4xl font-bold">Add question</h1>
      <TabBar active={activeTab} onSelect={setActiveTab} />
      <div role="tabpanel" className="pt-4">
        {activeTab === 'short-text' ? (
          <ShortTextForm worksheetId={worksheetId} />
        ) : activeTab === 'multi-text' ? (
          <MultiTextForm worksheetId={worksheetId} />
        ) : activeTab === 'single-choice' ? (
          <SingleChoiceForm worksheetId={worksheetId} />
        ) : (
          <MultipleChoiceForm worksheetId={worksheetId} />
        )}
      </div>
    </div>
  )
}
