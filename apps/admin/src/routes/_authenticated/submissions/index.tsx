import { Link, createFileRoute } from '@tanstack/react-router'

import type { Worksheet } from '#/server/worksheets/get-worksheet'
import { listWorksheets } from '#/server/worksheets/list-worksheets'

export const Route = createFileRoute('/_authenticated/submissions/')({
  loader: () => listWorksheets(),
  component: Submissions,
})

// The created date is a plain ISO prefix. It keeps the server render
// and the client hydration identical, with no locale or zone shift.
function createdDate(worksheet: Worksheet) {
  return worksheet.createdAt.slice(0, 10)
}

// One table row. The title is the link to the submissions page of
// that worksheet, so each row reaches that page.
function WorksheetRow({ worksheet }: { worksheet: Worksheet }) {
  return (
    <tr className="border-b">
      <td className="px-4 py-2">
        <Link
          to="/submissions/$worksheetId"
          params={{ worksheetId: worksheet.id }}
          className="hover:underline"
        >
          {worksheet.title}
        </Link>
      </td>
      <td className="px-4 py-2">{createdDate(worksheet)}</td>
    </tr>
  )
}

function Submissions() {
  const data = Route.useLoaderData()
  const worksheets = data?.worksheets ?? []
  // The API counts all active worksheets of the user, not only the
  // rows on this page. With no data the count is unknown, so no
  // number shows.
  const total = data?.total

  return (
    <div className="p-8">
      <h1 className="mb-4 text-4xl font-bold">
        Submissions{total === undefined ? '' : ` (${total})`}
      </h1>
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="border-b px-4 py-2">Title</th>
            <th className="border-b px-4 py-2">Created</th>
          </tr>
        </thead>
        <tbody>
          {worksheets.length === 0 ? (
            <tr>
              <td className="px-4 py-2 text-neutral-500" colSpan={2}>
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
