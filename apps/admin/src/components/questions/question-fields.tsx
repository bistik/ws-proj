// The field renderers and zod schemas of the question forms. Create
// and edit share them, so the validation rules live in one place.
import type { AnyFieldApi } from '@tanstack/react-form'
import { z } from 'zod'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

// The API also allows no prompt, but the form requires one. Trim
// first, then at least 1 character.
export const promptSchema = z.string().trim().min(1, 'Enter a prompt.')

// Same rules as the API points: a whole number, 0 or more. The type
// message covers a cleared field, which sends NaN.
export const pointsSchema = z
  .number({ message: 'Enter a number.' })
  .int('Points must be a whole number.')
  .min(0, 'Points must be 0 or more.')

// Same rules as the API position: a whole number, 1 or more.
export const positionSchema = z
  .number({ message: 'Enter a number.' })
  .int('Position must be a whole number.')
  .min(1, 'Position must be 1 or more.')

// The label of one choice option. Trim first, then at least
// 1 character.
export const optionLabelSchema = z
  .string()
  .trim()
  .min(1, 'Enter an option label.')

export const answerFormatOptions = ['text', 'number'] as const
export type AnswerFormat = (typeof answerFormatOptions)[number]

export const fieldSizeOptions = ['small', 'medium', 'large'] as const
export type FieldSize = (typeof fieldSizeOptions)[number]

// Exactly one option of a single choice question must be correct. The
// API also rejects other counts, but the form checks before the
// request goes out. The check runs per radio field, so a radio write
// clears the message. The return type is wide, so the two count
// validators share one signature.
export const isCorrectValidator = ({
  fieldApi,
}: {
  fieldApi: AnyFieldApi
}): string | undefined => {
  const options = fieldApi.form.getFieldValue('options')
  const correctCount = options.filter(
    (option: { isCorrect: boolean }) => option.isCorrect,
  ).length
  if (correctCount === 1) {
    return
  }
  return 'Mark exactly one option as correct.'
}

// At least one option of a multiple choice question must be correct.
// The API also rejects other counts, but the form checks before the
// request goes out. The check runs per checkbox field, so a checkbox
// write clears the message.
export const hasCorrectOptionValidator = ({
  fieldApi,
}: {
  fieldApi: AnyFieldApi
}): string | undefined => {
  const options = fieldApi.form.getFieldValue('options')
  const correctCount = options.filter(
    (option: { isCorrect: boolean }) => option.isCorrect,
  ).length
  if (correctCount >= 1) {
    return
  }
  return 'Mark at least one option as correct.'
}

// The first validation message of a field, or nothing.
function FieldError({ field }: { field: AnyFieldApi }) {
  const issue = field.state.meta.errors.at(0)
  return issue ? (
    <p className="text-destructive text-sm">{issue.message}</p>
  ) : null
}

// The prompt text field body of the question forms.
export function renderPromptField(field: AnyFieldApi) {
  return (
    <div className="grid gap-2">
      <Label htmlFor="prompt">Prompt text</Label>
      <Input
        id="prompt"
        name="prompt"
        defaultValue={field.state.value}
        onBlur={(event) => {
          // A change before hydration never reaches the form
          // state. The blur syncs the input value as a catch.
          field.handleChange(event.target.value)
          field.handleBlur()
        }}
        onChange={(event) => field.handleChange(event.target.value)}
      />
      <FieldError field={field} />
    </div>
  )
}

// The points field body of the question forms.
export function renderPointsField(field: AnyFieldApi) {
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
        defaultValue={Number.isNaN(field.state.value) ? '' : field.state.value}
        onBlur={(event) => {
          // A change before hydration never reaches the form
          // state. The blur syncs the input value as a catch.
          field.handleChange(event.target.valueAsNumber)
          field.handleBlur()
        }}
        onChange={(event) => field.handleChange(event.target.valueAsNumber)}
      />
      <FieldError field={field} />
    </div>
  )
}

// The position field body of the question forms.
export function renderPositionField(field: AnyFieldApi) {
  return (
    <div className="grid gap-2">
      <Label htmlFor="position">Position</Label>
      <Input
        id="position"
        name="position"
        type="number"
        min={1}
        step={1}
        defaultValue={Number.isNaN(field.state.value) ? '' : field.state.value}
        onBlur={(event) => {
          // A change before hydration never reaches the form
          // state. The blur syncs the input value as a catch.
          field.handleChange(event.target.valueAsNumber)
          field.handleBlur()
        }}
        onChange={(event) => field.handleChange(event.target.valueAsNumber)}
      />
      <FieldError field={field} />
    </div>
  )
}

// The answer format select body of the text question forms.
export function renderAnswerFormatField(field: AnyFieldApi, id: string) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>Answer format</Label>
      <select
        id={id}
        name={id}
        className="border-input bg-background h-9 rounded-md border px-3"
        value={field.state.value}
        onBlur={(event) => {
          field.handleChange(event.target.value)
          field.handleBlur()
        }}
        onChange={(event) => field.handleChange(event.target.value)}
      >
        {answerFormatOptions.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      <FieldError field={field} />
    </div>
  )
}

// The field size select body of the text question forms.
export function renderFieldSizeField(field: AnyFieldApi, id: string) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>Field size</Label>
      <select
        id={id}
        name={id}
        className="border-input bg-background h-9 rounded-md border px-3"
        value={field.state.value}
        onBlur={(event) => {
          field.handleChange(event.target.value)
          field.handleBlur()
        }}
        onChange={(event) => field.handleChange(event.target.value)}
      >
        {fieldSizeOptions.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      <FieldError field={field} />
    </div>
  )
}
