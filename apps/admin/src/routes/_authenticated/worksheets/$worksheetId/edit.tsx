import { useForm } from '@tanstack/react-form'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'

import { createFileRoute, useNavigate } from '@tanstack/react-router'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { StatusPage } from '@/components/ui/status-page'
import { listUnits } from '@/server/units/list-units'
import type { UnitWithWorksheets } from '@/server/units/list-units'
import { getWorksheet } from '@/server/worksheets/get-worksheet'
import type { Worksheet } from '@/server/worksheets/get-worksheet'
import { updateWorksheet } from '@/server/worksheets/update-worksheet'
import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute(
  '/_authenticated/worksheets/$worksheetId/edit',
)({
  head: () => ({ meta: [pageTitle('Worksheets')] }),
  loader: async ({ params }) => {
    const worksheet = await getWorksheet({
      data: { worksheetId: params.worksheetId },
    })
    // Load the units of the worksheet owner, so an admin sees only
    // units the worksheet accepts. A null list leaves the form usable.
    const units =
      worksheet.status === 'ok'
        ? await listUnits({
            data: {
              page: 1,
              limit: 100,
              order: 'asc',
              userId: worksheet.worksheet.userId,
            },
          })
        : null
    return { worksheet, units }
  },
  component: EditWorksheet,
})

// Same rules as the API title schema: trim first, then 1 to 255
// characters.
const titleSchema = z
  .string()
  .trim()
  .min(1, 'Enter a title.')
  .max(255, 'The title must be at most 255 characters.')

// The edit form of a worksheet. The save action sends the title and
// the publish flag always, and the unit only when it changed.
function WorksheetEditForm({
  worksheetId,
  worksheet,
  units,
}: {
  worksheetId: string
  worksheet: Worksheet
  units: UnitWithWorksheets[]
}) {
  const navigate = useNavigate()

  // The unit the worksheet stores. The empty string means no unit.
  // It maps to the No unit option.
  const loadedUnitId = worksheet.unitId ?? ''
  // Admin lists return every owner's units. The worksheet accepts only
  // units of its own owner.
  const ownerUnits = units.filter(
    (unit) => unit.userId === worksheet.userId,
  )
  // The stored unit is missing from the loaded list when it was
  // soft-deleted or falls beyond the 100-unit list cap. One extra
  // option keeps the select showing the true state.
  const staleUnitId =
    worksheet.unitId !== null &&
    !ownerUnits.some((unit) => unit.id === worksheet.unitId)
      ? worksheet.unitId
      : null

  const form = useForm({
    defaultValues: {
      title: worksheet.title,
      isPublished: worksheet.isPublished,
      unitId: loadedUnitId,
    },
    onSubmit: async ({ value }) => {
      try {
        const result = await updateWorksheet({
          data: {
            worksheetId,
            title: value.title,
            isPublished: value.isPublished,
            // Send the unit only when it changed. Undefined keeps
            // the stored link, so a stale unitId is never resent.
            unitId:
              value.unitId === loadedUnitId ? undefined : value.unitId || null,
          },
        })
        if (result.status === 'not-found') {
          // The worksheet was deleted while the form was open. The
          // detail page shows the not-found state, like the loader
          // does.
          await navigate({
            to: '/worksheets/$worksheetId',
            params: { worksheetId },
          })
          return
        }
        if (result.status === 'error') {
          // A 400 message covers the causes a retry cannot fix, like
          // a title over 255 characters. Null shows the generic
          // wording.
          toast.error(result.message ?? 'Save worksheet failed. Try again.')
          return
        }
        toast.success('Worksheet saved')
        // Waits for the navigation, so isSubmitting stays on until
        // the target page is live. No second update slips in.
        await navigate({
          to: '/worksheets/$worksheetId',
          params: { worksheetId },
        })
      } catch (error) {
        console.error('update worksheet failed: the request threw', error)
        toast.error('Save worksheet failed. Try again.')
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
      <form.Field name="unitId">
        {(field) => (
          <div className="grid gap-2">
            <Label htmlFor="unit">Unit</Label>
            <select
              id="unit"
              name="unit"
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
              <option value="">No unit</option>
              {ownerUnits.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.title}
                </option>
              ))}
              {staleUnitId ? (
                <option value={staleUnitId}>Deleted unit</option>
              ) : null}
            </select>
          </div>
        )}
      </form.Field>
      <form.Field name="isPublished">
        {(field) => (
          <div className="flex items-center gap-2">
            <input
              id="published"
              name="published"
              type="checkbox"
              checked={field.state.value}
              onBlur={() => field.handleBlur()}
              onChange={(event) => field.handleChange(event.target.checked)}
            />
            <Label htmlFor="published">Published</Label>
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
                data-testid="save-worksheet-spinner"
              />
            ) : null}
            Save
          </Button>
        )}
      </form.Subscribe>
    </form>
  )
}

function EditWorksheet() {
  const { worksheetId } = Route.useParams()
  const { worksheet, units } = Route.useLoaderData()

  // The wording matches the worksheet view page for the same input.
  if (worksheet.status === 'not-found') {
    return (
      <StatusPage
        title="Worksheet not found"
        description="The worksheet does not exist, was deleted, or belongs to another user."
        status="not-found"
      />
    )
  }

  if (worksheet.status === 'error') {
    return (
      <StatusPage
        title="Edit worksheet"
        description="Could not load the worksheet. Try again."
        status="error"
      />
    )
  }

  return (
    <div className="p-8">
      <h1 className="text-4xl font-bold">Edit worksheet</h1>
      <WorksheetEditForm
        worksheetId={worksheetId}
        worksheet={worksheet.worksheet}
        units={units?.units ?? []}
      />
    </div>
  )
}
