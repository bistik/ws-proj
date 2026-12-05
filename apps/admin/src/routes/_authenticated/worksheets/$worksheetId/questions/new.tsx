import { useForm } from '@tanstack/react-form'
import { Loader2Icon } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { z } from 'zod'

import { createFileRoute, useNavigate } from '@tanstack/react-router'

import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { createMultiTextQuestion } from '#/server/questions/create-multi-text-question'
import { createShortTextQuestion } from '#/server/questions/create-short-text-question'

export const Route = createFileRoute(
  '/_authenticated/worksheets/$worksheetId/questions/new',
)({
  component: NewQuestion,
})

// The four question type tabs, in display order. A separate issue
// builds each form after the short text one.
const TABS = [
  { id: 'short-text', label: 'Short text' },
  { id: 'multi-text', label: 'Multi text' },
  { id: 'single-choice', label: 'Single choice' },
  { id: 'multiple-choice', label: 'Multiple choice' },
] as const

type TabId = (typeof TABS)[number]['id']

// The placeholder text of each tab without a form yet.
const TAB_PLACEHOLDERS: Record<
  Exclude<TabId, 'short-text' | 'multi-text'>,
  string
> = {
  'single-choice': 'The single choice form comes in a separate issue.',
  'multiple-choice': 'The multiple choice form comes in a separate issue.',
}

// The API also allows no prompt, but the form requires one. Trim
// first, then at least 1 character.
const promptSchema = z.string().trim().min(1, 'Enter a prompt.')

// Same rules as the API points: a whole number, 0 or more. The type
// message covers a cleared field, which sends NaN.
const pointsSchema = z
  .number({ message: 'Enter a number.' })
  .int('Points must be a whole number.')
  .min(0, 'Points must be 0 or more.')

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
    },
    onSubmit: async ({ value }) => {
      try {
        const question = await createShortTextQuestion({
          data: {
            worksheetId,
            promptText: value.promptText.trim(),
            points: value.points,
            slotLabel: value.slotLabel.trim() || null,
            expectedAnswer: value.expectedAnswer.trim() || null,
          },
        })
        if (!question) {
          toast.error('Add question failed. Try again.')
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
      <form.Field
        name="promptText"
        validators={{
          onChange: promptSchema,
        }}
      >
        {(field) => {
          const issue = field.state.meta.errors.at(0)
          return (
            <div className="grid gap-2">
              <Label htmlFor="prompt">Prompt text</Label>
              <Input
                id="prompt"
                name="prompt"
                onBlur={(event) => {
                  // A change before hydration never reaches the form
                  // state. The blur syncs the input value as a catch.
                  field.handleChange(event.target.value)
                  field.handleBlur()
                }}
                onChange={(event) => field.handleChange(event.target.value)}
              />
              {issue ? (
                <p className="text-destructive text-sm">{issue.message}</p>
              ) : null}
            </div>
          )
        }}
      </form.Field>
      <form.Field
        name="points"
        validators={{
          onChange: pointsSchema,
        }}
      >
        {(field) => {
          const issue = field.state.meta.errors.at(0)
          return (
            <div className="grid gap-2">
              <Label htmlFor="points">Points</Label>
              <Input
                id="points"
                name="points"
                type="number"
                min={0}
                step={1}
                // A cleared field keeps NaN in the form state for the
                // zod type check. Render an empty string instead, so
                // React does not write NaN into the DOM.
                defaultValue={
                  Number.isNaN(field.state.value) ? '' : field.state.value
                }
                onBlur={(event) => {
                  // A change before hydration never reaches the form
                  // state. The blur syncs the input value as a catch.
                  field.handleChange(event.target.valueAsNumber)
                  field.handleBlur()
                }}
                onChange={(event) =>
                  field.handleChange(event.target.valueAsNumber)
                }
              />
              {issue ? (
                <p className="text-destructive text-sm">{issue.message}</p>
              ) : null}
            </div>
          )
        }}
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

// One row of the multi text slot list. The label and the expected
// answer are optional.

// The form of the multi text tab. It sends one answer slot per text
// field of the learner form, numbered in display order.
function MultiTextForm({ worksheetId }: { worksheetId: string }) {
  const navigate = useNavigate()

  const form = useForm({
    defaultValues: {
      promptText: '',
      points: 1,
      slots: [{ slotLabel: '', expectedAnswer: '' }],
    },
    onSubmit: async ({ value }) => {
      try {
        const question = await createMultiTextQuestion({
          data: {
            worksheetId,
            promptText: value.promptText.trim(),
            points: value.points,
            answerSlots: value.slots.map((slot) => ({
              slotLabel: slot.slotLabel.trim() || null,
              expectedAnswer: slot.expectedAnswer.trim() || null,
            })),
          },
        })
        if (!question) {
          toast.error('Add question failed. Try again.')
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
      <form.Field
        name="promptText"
        validators={{
          onChange: promptSchema,
        }}
      >
        {(field) => {
          const issue = field.state.meta.errors.at(0)
          return (
            <div className="grid gap-2">
              <Label htmlFor="prompt">Prompt text</Label>
              <Input
                id="prompt"
                name="prompt"
                onBlur={(event) => {
                  // A change before hydration never reaches the form
                  // state. The blur syncs the input value as a catch.
                  field.handleChange(event.target.value)
                  field.handleBlur()
                }}
                onChange={(event) => field.handleChange(event.target.value)}
              />
              {issue ? (
                <p className="text-destructive text-sm">{issue.message}</p>
              ) : null}
            </div>
          )
        }}
      </form.Field>
      <form.Field
        name="points"
        validators={{
          onChange: pointsSchema,
        }}
      >
        {(field) => {
          const issue = field.state.meta.errors.at(0)
          return (
            <div className="grid gap-2">
              <Label htmlFor="points">Points</Label>
              <Input
                id="points"
                name="points"
                type="number"
                min={0}
                step={1}
                // A cleared field keeps NaN in the form state for the
                // zod type check. Render an empty string instead, so
                // React does not write NaN into the DOM.
                defaultValue={
                  Number.isNaN(field.state.value) ? '' : field.state.value
                }
                onBlur={(event) => {
                  // A change before hydration never reaches the form
                  // state. The blur syncs the input value as a catch.
                  field.handleChange(event.target.valueAsNumber)
                  field.handleBlur()
                }}
                onChange={(event) =>
                  field.handleChange(event.target.valueAsNumber)
                }
              />
              {issue ? (
                <p className="text-destructive text-sm">{issue.message}</p>
              ) : null}
            </div>
          )
        }}
      </form.Field>
      <form.Field name="slots" mode="array">
        {(slotsField) => {
          const slots = slotsField.state.value
          return (
            <div className="grid gap-2">
              {slots.map((_, index) => (
                <div
                  key={index}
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
                  slotsField.pushValue({ slotLabel: '', expectedAnswer: '' })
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
        ) : (
          <p className="max-w-md text-sm text-neutral-500">
            {TAB_PLACEHOLDERS[activeTab]}
          </p>
        )}
      </div>
    </div>
  )
}
