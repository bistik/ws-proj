import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { toast } from 'sonner'

import { StatusPage } from '@/components/ui/status-page'
import { WorksheetRowActions } from '@/components/worksheet-row-actions'
import { isoDatePrefix } from '@/lib/date'
import { getUnit } from '@/server/units/get-unit'
import { listUnitWorksheets } from '@/server/worksheets/list-unit-worksheets'
import { moveWorksheet } from '@/server/worksheets/move-worksheet'
import type { Worksheet } from '@/server/worksheets/get-worksheet'
import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute('/_authenticated/units/$unitId/')({
  head: () => ({ meta: [pageTitle('Units')] }),
  loader: async ({ params }) => {
    const unit = await getUnit({ data: { unitId: params.unitId } })
    // An unknown or foreign unit shows the not-found state, so the
    // worksheets call is not needed for it.
    if (unit.status !== 'ok') {
      return { unit, worksheets: null }
    }
    const worksheets = await listUnitWorksheets({
      data: { unitId: params.unitId },
    })
    return { unit, worksheets }
  },
  component: UnitDetail,
})

// One worksheet row with the position cell and the actions menu.
function UnitWorksheetRow({
  worksheet,
  canMoveUp,
  canMoveDown,
  onMove,
}: {
  worksheet: Worksheet
  canMoveUp: boolean
  canMoveDown: boolean
  onMove: (direction: 'up' | 'down') => Promise<void>
}) {
  return (
    <tr className="border-b">
      <td className="px-4 py-2">{worksheet.position}</td>
      <td className="px-4 py-2">
        <Link
          to="/worksheets/$worksheetId"
          params={{ worksheetId: worksheet.id }}
          className="hover:underline"
        >
          {worksheet.title}
        </Link>
      </td>
      <td className="px-4 py-2">{worksheet.isPublished ? 'Yes' : 'No'}</td>
      <td className="px-4 py-2">{isoDatePrefix(worksheet.createdAt)}</td>
      <td className="px-4 py-2">
        <WorksheetRowActions
          worksheet={worksheet}
          canMoveUp={canMoveUp}
          canMoveDown={canMoveDown}
          onMove={onMove}
        />
      </td>
    </tr>
  )
}

function UnitDetail() {
  const { unit, worksheets } = Route.useLoaderData()
  const router = useRouter()

  async function handleMove(worksheetId: string, direction: 'up' | 'down') {
    try {
      const result = await moveWorksheet({
        data: { worksheetId, direction },
      })
      if (result.status === 'ok') {
        toast.success(
          direction === 'up' ? 'Worksheet moved up' : 'Worksheet moved down',
        )
        await router.invalidate()
        return
      }
      toast.error(result.message ?? 'Move worksheet failed. Try again.')
    } catch (error) {
      console.error('move worksheet failed: the request threw', error)
      toast.error('Move worksheet failed. Try again.')
    }
  }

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
        title="Unit"
        description="Could not load the unit. Try again."
        status="error"
      />
    )
  }

  // A failed worksheet list shows its own message. It must not read
  // as an empty unit.
  if (worksheets == null) {
    return (
      <div className="p-8">
        <h1 className="mb-4 text-4xl font-bold">{unit.unit.title}</h1>
        <p className="text-sm text-destructive">
          Could not load the worksheets. Try again.
        </p>
      </div>
    )
  }

  const items = worksheets.worksheets
  // The total counts every worksheet of the unit, not only the rows
  // on this page.
  const hidden = worksheets.total - items.length

  const trackId = unit.unit.trackId
  const trackTitle = unit.unit.trackTitle

  return (
    <div className="p-8">
      <nav aria-label="Breadcrumb" className="mb-4 text-sm text-neutral-500">
        {trackId != null && trackTitle != null ? (
          <Link
            to="/tracks/$trackId"
            params={{ trackId }}
            className="hover:underline"
          >
            {trackTitle}
          </Link>
        ) : (
          <span>(No Track)</span>
        )}
        <span className="mx-1.5">/</span>
        <span>{unit.unit.title}</span>
      </nav>
      <h1 className="text-4xl font-bold">{unit.unit.title}</h1>
      <p className="my-4">
        <Link
          to="/units/$unitId/edit"
          params={{ unitId: unit.unit.id }}
          className="text-sm font-medium underline"
        >
          Edit unit
        </Link>
      </p>
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="border-b px-4 py-2">Position</th>
            <th className="border-b px-4 py-2">Title</th>
            <th className="border-b px-4 py-2">Is Published?</th>
            <th className="border-b px-4 py-2">Created</th>
            <th className="border-b px-4 py-2">Actions</th>
          </tr>
        </thead>
        <tbody>
          {items.length === 0 ? (
            <tr>
              <td className="px-4 py-2 text-neutral-500" colSpan={5}>
                No worksheets in this unit yet.
              </td>
            </tr>
          ) : (
            items.map((worksheet, index) => (
              <UnitWorksheetRow
                key={worksheet.id}
                worksheet={worksheet}
                canMoveUp={index > 0}
                canMoveDown={index < items.length - 1}
                onMove={(direction) => handleMove(worksheet.id, direction)}
              />
            ))
          )}
        </tbody>
      </table>
      {hidden > 0 ? (
        <p className="mt-2 text-sm text-neutral-500">
          And {hidden} more worksheet{hidden === 1 ? '' : 's'}.
        </p>
      ) : null}
    </div>
  )
}
