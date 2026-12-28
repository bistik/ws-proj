import { Link, createFileRoute } from '@tanstack/react-router'

import { WorksheetRowActions } from '@/components/worksheet-row-actions'
import { isoDatePrefix } from '@/lib/date'
import { listWorksheets } from '@/server/worksheets/list-worksheets'
import type { WorksheetWithSubmissions } from '@/server/worksheets/list-worksheets'
import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute('/_authenticated/worksheets/')({
  head: () => ({ meta: [pageTitle('Worksheets')] }),
  // Keep the old page behavior: every worksheet of the user, newest
  // first, in one batch of up to 100 rows.
  loader: () =>
    listWorksheets({
      data: { page: 1, limit: 100, hasSubmissions: false, order: 'desc' },
    }),
  component: Worksheets,
})

// One table row. The actions menu is a shadcn dropdown like the
// navbar menu, so it opens only after hydration.
function WorksheetRow({
  worksheet,
}: {
  worksheet: WorksheetWithSubmissions
}) {
  return (
    <tr className="border-b">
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
      <td className="px-4 py-2">
        <div>{worksheet.ownerName}</div>
        <div className="text-neutral-500">{worksheet.ownerEmail}</div>
      </td>
      <td className="px-4 py-2">{isoDatePrefix(worksheet.createdAt)}</td>
      <td className="px-4 py-2 text-right">
        <WorksheetRowActions worksheet={worksheet} showAddQuestion />
      </td>
    </tr>
  )
}

function Worksheets() {
  const data = Route.useLoaderData()
  const worksheets = data?.worksheets ?? []
  // The API counts all active worksheets of the user, not only the
  // rows on this page. With no data the count is unknown, so no
  // number shows.
  const total = data?.total

  return (
    <div className="p-8">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-4xl font-bold">
          Worksheets{total === undefined ? '' : ` (${total})`}
        </h1>
        <Link
          to="/worksheets/new"
          className="text-sm font-medium text-neutral-600 hover:text-neutral-900"
        >
          Create worksheet
        </Link>
      </div>
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="border-b px-4 py-2">Title</th>
            <th className="border-b px-4 py-2">Is Published?</th>
            <th className="border-b px-4 py-2">Owner</th>
            <th className="border-b px-4 py-2">Created</th>
            <th className="w-24 border-b px-4 py-2" />
          </tr>
        </thead>
        <tbody>
          {worksheets.length === 0 ? (
            <tr>
              <td className="px-4 py-2 text-neutral-500" colSpan={5}>
                No worksheets yet.
              </td>
            </tr>
          ) : (
            worksheets.map((worksheet) => (
              <WorksheetRow key={worksheet.id} worksheet={worksheet} />
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}
