import { Link, createFileRoute } from '@tanstack/react-router'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { Worksheet } from '@/server/worksheets/get-worksheet'
import { listWorksheets } from '@/server/worksheets/list-worksheets'

export const Route = createFileRoute('/_authenticated/worksheets/')({
  // Keep the old page behavior: every worksheet of the user, newest
  // first, in one batch of up to 100 rows.
  loader: () =>
    listWorksheets({
      data: { page: 1, limit: 100, hasSubmissions: false, order: 'desc' },
    }),
  component: Worksheets,
})

// The created date is a plain ISO prefix. It keeps the server render
// and the client hydration identical, with no locale or zone shift.
function createdDate(worksheet: Worksheet) {
  return worksheet.createdAt.slice(0, 10)
}

// One table row. The actions menu is a shadcn dropdown like the
// navbar menu, so it opens only after hydration.
function WorksheetRow({ worksheet }: { worksheet: Worksheet }) {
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
      <td className="px-4 py-2">{createdDate(worksheet)}</td>
      <td className="px-4 py-2 text-right">
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger
            aria-label="Actions"
            className="cursor-pointer rounded px-2 py-1 text-sm hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            ⋯
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40">
            <DropdownMenuItem asChild>
              <Link
                to="/worksheets/$worksheetId/edit"
                params={{ worksheetId: worksheet.id }}
              >
                Edit worksheet
              </Link>
            </DropdownMenuItem>
            {/* The API rejects question changes while the worksheet is
            published, so the link shows only for a draft. */}
            {!worksheet.isPublished ? (
              <DropdownMenuItem asChild>
                <Link
                  to="/worksheets/$worksheetId/questions/new"
                  params={{ worksheetId: worksheet.id }}
                >
                  Add question
                </Link>
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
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
            <th className="border-b px-4 py-2">Created</th>
            <th className="w-24 border-b px-4 py-2" />
          </tr>
        </thead>
        <tbody>
          {worksheets.length === 0 ? (
            <tr>
              <td className="px-4 py-2 text-neutral-500" colSpan={4}>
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
