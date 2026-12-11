import { Link, createFileRoute } from '@tanstack/react-router'

import type { UnitWithWorksheets } from '@/server/units/list-units'
import { listUnits } from '@/server/units/list-units'

export const Route = createFileRoute('/_authenticated/units/')({
  // Page 1, up to 100 rows, newest first, like the worksheets index.
  loader: () => listUnits({ data: { page: 1, limit: 100, order: 'desc' } }),
  component: Units,
})

// The created date is a plain ISO prefix. It keeps the server render
// and the client hydration identical, with no locale or zone shift.
function createdDate(unit: UnitWithWorksheets) {
  return unit.createdAt.slice(0, 10)
}

function Units() {
  const data = Route.useLoaderData()
  const units = data?.units ?? []

  return (
    <div className="p-8">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-4xl font-bold">Units</h1>
        <Link
          to="/units/new"
          className="text-sm font-medium text-neutral-600 hover:text-neutral-900"
        >
          Create unit
        </Link>
      </div>
      {/* Read-only listing. No actions column and no row links. */}
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="border-b px-4 py-2">Title</th>
            <th className="border-b px-4 py-2">Worksheets</th>
            <th className="border-b px-4 py-2">Created</th>
          </tr>
        </thead>
        <tbody>
          {units.length === 0 ? (
            <tr>
              <td className="px-4 py-2 text-neutral-500" colSpan={3}>
                No units yet.
              </td>
            </tr>
          ) : (
            units.map((unit) => (
              <tr key={unit.id} className="border-b">
                <td className="px-4 py-2">{unit.title}</td>
                <td className="px-4 py-2">{unit.worksheetCount}</td>
                <td className="px-4 py-2">{createdDate(unit)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}
