import { useForm } from '@tanstack/react-form'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'

import { createFileRoute, useNavigate } from '@tanstack/react-router'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createBadge } from '@/server/badges/create-badge'

export const Route = createFileRoute('/_authenticated/badges/new')({
  component: NewBadge,
})

// Same rules as the API title schema: trim first, then 1 to 200
// characters.
const titleSchema = z
  .string()
  .trim()
  .min(1, 'Enter a title.')
  .max(200, 'The title must be at most 200 characters.')

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp']
const MAX_IMAGE_BYTES = 2 * 1024 * 1024

// Same rules as the API image schema: PNG, JPEG, or WebP, at most 2 MB.
const imageSchema = z
  .instanceof(File, { message: 'Select an image.' })
  .refine(
    (file) => IMAGE_TYPES.includes(file.type),
    'The image must be a PNG, JPEG, or WebP file.',
  )
  .refine(
    (file) => file.size <= MAX_IMAGE_BYTES,
    'The image must be at most 2 MB.',
  )

function NewBadge() {
  const navigate = useNavigate()

  const form = useForm({
    defaultValues: { title: '', image: null as File | null },
    onSubmit: async ({ value }) => {
      try {
        const formData = new FormData()
        formData.set('title', value.title)
        if (value.image) {
          formData.set('image', value.image)
        }
        const badge = await createBadge({ data: formData })
        if (!badge) {
          toast.error('Create badge failed. Try again.')
          return
        }
        toast.success('Badge created')
        // Waits for the /badges loader, so isSubmitting stays on until
        // the index page is live. No second create slips in.
        await navigate({ to: '/badges' })
      } catch (error) {
        console.error('create badge failed: the request threw', error)
        toast.error('Create badge failed. Try again.')
      }
    },
  })

  return (
    <div className="p-8">
      <h1 className="mb-4 text-4xl font-bold">Add badge</h1>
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
        <form.Field
          name="image"
          validators={{
            onChange: imageSchema,
          }}
        >
          {(field) => {
            const issue = field.state.meta.errors.at(0)
            return (
              <div className="grid gap-2">
                <Label htmlFor="image">Image</Label>
                <Input
                  id="image"
                  name="image"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(event) =>
                    field.handleChange(event.target.files?.[0] ?? null)
                  }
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
          {(isSubmitting: boolean) => (
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? (
                <Loader2Icon
                  className="animate-spin"
                  data-testid="create-badge-spinner"
                />
              ) : null}
              Create badge
            </Button>
          )}
        </form.Subscribe>
      </form>
    </div>
  )
}
