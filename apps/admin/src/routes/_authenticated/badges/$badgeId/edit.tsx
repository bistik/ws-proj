import { useForm } from '@tanstack/react-form'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'

import { createFileRoute, useNavigate } from '@tanstack/react-router'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { getBadge } from '@/server/badges/get-badge'
import type { Badge } from '@/server/badges/list-badges'
import { updateBadge } from '@/server/badges/update-badge'

export const Route = createFileRoute('/_authenticated/badges/$badgeId/edit')({
  loader: ({ params }) => getBadge({ data: { badgeId: params.badgeId } }),
  component: EditBadge,
})

// Same rules as the API title schema: trim first, then 1 to 200
// characters.
const titleSchema = z
  .string()
  .trim()
  .min(1, 'Enter a title.')
  .max(200, 'The title must be at most 200 characters.')

const MAX_IMAGE_BYTES = 2 * 1024 * 1024
const IMAGE_ERROR = 'The image must be a PNG, JPEG, or WebP file.'

function startsWith(bytes: Uint8Array, signature: number[]) {
  return signature.every((byte, index) => bytes[index] === byte)
}

// Match the API signature check, so the client does not depend on
// the browser MIME value.
async function hasImageSignature(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const png = startsWith(
    bytes,
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  )
  const jpeg = startsWith(bytes, [0xff, 0xd8, 0xff])
  const webp =
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    bytes.length >= 12 &&
    String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === 'WEBP'
  return png || jpeg || webp
}

// The image is optional here. A selected file follows the same API
// rules as the create form: PNG, JPEG, or WebP, at most 2 MB.
const imageSchema = z
  .instanceof(File, { message: 'Select an image.' })
  .refine(
    (file) => file.size <= MAX_IMAGE_BYTES,
    'The image must be at most 2 MB.',
  )
  .nullable()

const imageSignatureSchema = z
  .instanceof(File, { message: 'Select an image.' })
  .refine(hasImageSignature, IMAGE_ERROR)
  .nullable()

// The edit form of a badge. The save action sends the title always
// and the image only when a new file is present.
function BadgeEditForm({ badgeId, badge }: { badgeId: string; badge: Badge }) {
  const navigate = useNavigate()

  const form = useForm({
    defaultValues: { title: badge.title, image: null as File | null },
    onSubmit: async ({ value }) => {
      try {
        const formData = new FormData()
        formData.set('badgeId', badgeId)
        formData.set('title', value.title)
        if (value.image) {
          formData.set('image', value.image)
        }
        const result = await updateBadge({ data: formData })
        if (result.status === 'not-found') {
          toast.error(
            'Badge not found. It was deleted or belongs to another user.',
          )
          await navigate({ to: '/badges' })
          return
        }
        if (result.status === 'error') {
          toast.error(result.message ?? 'Save badge failed. Try again.')
          return
        }
        toast.success('Badge saved')
        // Waits for the navigation, so isSubmitting stays on until
        // the target page is live. No second update slips in.
        await navigate({ to: '/badges' })
      } catch (error) {
        console.error('update badge failed: the request threw', error)
        toast.error('Save badge failed. Try again.')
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
                defaultValue={field.state.value}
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
          onChangeAsync: imageSignatureSchema,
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
              ) : (
                <p className="text-sm">
                  <a
                    href={badge.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:underline"
                  >
                    {badge.url}
                  </a>
                </p>
              )}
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
                data-testid="save-badge-spinner"
              />
            ) : null}
            Save
          </Button>
        )}
      </form.Subscribe>
    </form>
  )
}

function EditBadge() {
  const { badgeId } = Route.useParams()
  const badge = Route.useLoaderData()

  if (badge.status === 'not-found') {
    return (
      <div className="p-8">
        <h1 className="text-4xl font-bold">Badge not found</h1>
        <p className="mt-2 text-sm text-neutral-500">
          The badge does not exist, was deleted, or belongs to another user.
        </p>
      </div>
    )
  }

  if (badge.status === 'error') {
    return (
      <div className="p-8">
        <h1 className="text-4xl font-bold">Edit badge</h1>
        <p className="mt-2 text-sm text-destructive">
          Could not load the badge. Try again.
        </p>
      </div>
    )
  }

  return (
    <div className="p-8">
      <h1 className="text-4xl font-bold">Edit badge</h1>
      <BadgeEditForm badgeId={badgeId} badge={badge.badge} />
    </div>
  )
}
