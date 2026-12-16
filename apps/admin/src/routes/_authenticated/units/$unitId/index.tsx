import { Link, createFileRoute } from '@tanstack/react-router'

import { getUnit } from '@/server/units/get-unit'
import { listUnitWorksheets } from '@/server/worksheets/list-unit-worksheets'
import type { WorksheetWithSubmissions } from '@/server/worksheets/list-worksheets'

export const Route = createFileRoute('/_authenticated/units/$unitId/')({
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

// The created date is a plain ISO prefix. It keeps the server render
// and the client hydration identical, with no locale or zone shift.
function createdDate(worksheet: WorksheetWithSubmissions) {
  return worksheet.createdAt.slice(0, 10)
}

function UnitDetail() {
  const { unit, worksheets } = Route.useLoaderData()

  if (unit.status === 'not-found') {
    return (
      <div className="p-8">
        <h1 className="text-4xl font-bold">Unit not found</h1>
        <p className="mt-2 text-sm text-neutral-500">
          The unit does not exist, was deleted, or belongs to another user.
        </p>
      </div>
    )
  }

  if (unit.status === 'error') {
    return (
      <div className="p-8">
        <h1 className="text-4xl font-bold">Unit</h1>
        <p className="mt-2 text-sm text-destructive">
          Could not load the unit. Try again.
        </p>
      </div>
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
            <th className="border-b px-4 py-2">Title</th>
            <th className="border-b px-4 py-2">Is Published?</th>
            <th className="border-b px-4 py-2">Created</th>
          </tr>
        </thead>
        <tbody>
          {items.length === 0 ? (
            <tr>
              <td className="px-4 py-2 text-neutral-500" colSpan={3}>
                No worksheets in this unit yet.
              </td>
            </tr>
          ) : (
            items.map((worksheet) => (
              <tr key={worksheet.id} className="border-b">
                <td className="px-4 py-2">
                  <Link
                    to="/worksheets/$worksheetId"
                    params={{ worksheetId: worksheet.id }}
                    className="hover:underline"
                  >
                    {worksheet.title}
                  </Link>
                </td>
                <td className="px-4 py-2">
                  {worksheet.isPublished ? 'Yes' : 'No'}
                </td>
                <td className="px-4 py-2">{createdDate(worksheet)}</td>
              </tr>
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
