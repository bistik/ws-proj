import { useForm } from '@tanstack/react-form'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'

import { createFileRoute, useNavigate } from '@tanstack/react-router'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { StatusPage } from '@/components/ui/status-page'
import { getUnit } from '@/server/units/get-unit'
import type { Unit } from '@/server/units/list-units'
import { listTracks } from '@/server/tracks/list-tracks'
import type { TrackWithUnits } from '@/server/tracks/list-tracks'
import { updateUnit } from '@/server/units/update-unit'
import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute('/_authenticated/units/$unitId/edit')({
  head: () => ({ meta: [pageTitle('Units')] }),
  loader: async ({ params }) => {
    const unit = await getUnit({ data: { unitId: params.unitId } })
    // Load the tracks of the unit owner, so an admin sees only tracks
    // the unit accepts. A null list leaves the form usable.
    const tracks =
      unit.status === 'ok'
        ? await listTracks({
            data: {
              page: 1,
              limit: 100,
              order: 'asc',
              userId: unit.unit.userId,
            },
          })
        : null
    return { unit, tracks }
  },
  component: EditUnit,
})

// Same rules as the API title schema: trim first, then 1 to 200
// characters.
const titleSchema = z
  .string()
  .trim()
  .min(1, 'Enter a title.')
  .max(200, 'The title must be at most 200 characters.')

// The edit form of a unit. The save action sends the title always
// and the track only when it changed.
function UnitEditForm({
  unitId,
  unit,
  tracks,
}: {
  unitId: string
  unit: Unit
  tracks: TrackWithUnits[]
}) {
  const navigate = useNavigate()

  // The track the unit stores. The empty string means no track. It
  // maps to the No track option.
  const loadedTrackId = unit.trackId ?? ''
  // Admin lists return every owner's tracks. The unit accepts only
  // tracks of its own owner.
  const ownerTracks = tracks.filter(
    (track) => track.userId === unit.userId,
  )
  // The stored track is missing from the loaded list when it was
  // soft-deleted or falls beyond the 100-track list cap. One extra
  // option shows the stored track id without guessing the cause.
  const staleTrackId =
    unit.trackId !== null &&
    !ownerTracks.some((track) => track.id === unit.trackId)
      ? unit.trackId
      : null

  const form = useForm({
    defaultValues: {
      title: unit.title,
      trackId: loadedTrackId,
    },
    onSubmit: async ({ value }) => {
      try {
        const result = await updateUnit({
          data: {
            unitId,
            title: value.title,
            // Send the track only when it changed. Omit the key
            // otherwise, so a stale trackId is never resent.
            ...(value.trackId === loadedTrackId
              ? {}
              : { trackId: value.trackId || null }),
          },
        })
        if (result.status === 'not-found') {
          // The unit was deleted while the form was open. The list
          // page hides it, like the loader does.
          toast.error(
            'Unit not found. It was deleted or belongs to another user.',
          )
          await navigate({ to: '/units' })
          return
        }
        if (result.status === 'error') {
          // A 400 message covers the causes a retry cannot fix. Null
          // shows the generic wording.
          toast.error(result.message ?? 'Save unit failed. Try again.')
          return
        }
        toast.success('Unit saved')
        // Waits for the navigation, so isSubmitting stays on until
        // the target page is live. No second update slips in.
        await navigate({ to: '/units' })
      } catch (error) {
        console.error('update unit failed: the request threw', error)
        toast.error('Save unit failed. Try again.')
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
      <form.Field name="trackId">
        {(field) => (
          <div className="grid gap-2">
            <Label htmlFor="track">Track</Label>
            <select
              id="track"
              name="track"
              className="border-input bg-background h-9 rounded-md border px-3"
              value={field.state.value}
              onBlur={(event) => {
                // A change before hydration never reaches the form
                // state. The blur syncs the select value as a catch.
                field.handleChange(event.target.value)
                field.handleBlur()
              }}
              onChange={(event) => field.handleChange(event.target.value)}
            >
              <option value="">No track</option>
              {ownerTracks.map((track) => (
                <option key={track.id} value={track.id}>
                  {track.title}
                </option>
              ))}
              {staleTrackId ? (
                <option value={staleTrackId}>Track {staleTrackId}</option>
              ) : null}
            </select>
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
                data-testid="save-unit-spinner"
              />
            ) : null}
            Save
          </Button>
        )}
      </form.Subscribe>
    </form>
  )
}

function EditUnit() {
  const { unitId } = Route.useParams()
  const { unit, tracks } = Route.useLoaderData()

  // The wording matches the worksheet edit page for the same input.
  if (unit.status === 'not-found') {
    return (
      <StatusPage
        title="Unit not found"
        description="The unit does not exist, was deleted, or belongs to another user."
        status="not-found"
      />
    )
  }

  if (unit.status === 'error') {
    return (
      <StatusPage
        title="Edit unit"
        description="Could not load the unit. Try again."
        status="error"
      />
    )
  }

  return (
    <div className="p-8">
      <h1 className="text-4xl font-bold">Edit unit</h1>
      <UnitEditForm
        unitId={unitId}
        unit={unit.unit}
        tracks={tracks?.tracks ?? []}
      />
    </div>
  )
}
