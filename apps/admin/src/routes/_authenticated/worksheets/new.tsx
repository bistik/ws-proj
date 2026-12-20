import { useForm } from '@tanstack/react-form'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'

import { createFileRoute, useNavigate } from '@tanstack/react-router'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createWorksheet } from '@/server/worksheets/create-worksheet'
import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute('/_authenticated/worksheets/new')({
  head: () => ({ meta: [pageTitle('Worksheets')] }),
  component: NewWorksheet,
})

// Same rules as the API title schema: trim first, then 1 to 255
// characters.
const titleSchema = z
  .string()
  .trim()
  .min(1, 'Enter a title.')
  .max(255, 'The title must be at most 255 characters.')

function NewWorksheet() {
  const navigate = useNavigate()

  const form = useForm({
    defaultValues: { title: '' },
    onSubmit: async ({ value }) => {
      try {
        const worksheet = await createWorksheet({
          data: { title: value.title },
        })
        if (!worksheet) {
          toast.error('Create worksheet failed. Try again.')
          return
        }
        toast.success('Worksheet created')
        // Waits for the /worksheets loader, so isSubmitting stays on
        // until the index page is live. No second create slips in.
        await navigate({ to: '/worksheets' })
      } catch (error) {
        console.error('create worksheet failed: the request threw', error)
        toast.error('Create worksheet failed. Try again.')
      }
    },
  })

  return (
    <div className="p-8">
      <h1 className="mb-4 text-4xl font-bold">New worksheet</h1>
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
          name="title"
          validators={{
            onChange: titleSchema,
          }}
        >
          {(field) => {
            // The zod validator reports errors as Standard Schema
            // issues with a message.
            const issue = field.state.meta.errors.at(0)
            return (
              <div className="grid gap-2">
                <Label htmlFor="title">Title</Label>
                <Input
                  id="title"
                  name="title"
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
        {/* form.Subscribe gives the submit state, so the page needs
        no local state for it. */}
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? (
                <Loader2Icon
                  className="animate-spin"
                  data-testid="create-worksheet-spinner"
                />
              ) : null}
              Create worksheet
            </Button>
          )}
        </form.Subscribe>
      </form>
    </div>
  )
}
