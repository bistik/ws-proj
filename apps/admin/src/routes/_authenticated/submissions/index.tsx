import {
  Link,
  createFileRoute,
  redirect,
  stripSearchParams,
  useHydrated,
  useNavigate,
} from '@tanstack/react-router'
import type { SearchSchemaInput } from '@tanstack/react-router'

import { listWorksheets } from '@/server/worksheets/list-worksheets'
import type {
  ListWorksheetsResult,
  WorksheetWithSubmissions,
} from '@/server/worksheets/list-worksheets'

// Rows per page on the index.
const PAGE_SIZE = 20

// The page search param. A positive integer, default 1.
function parsePage(raw: unknown) {
  const page = typeof raw === 'number' ? raw : Number(raw)
  return Number.isInteger(page) && page >= 1 ? page : 1
}

export const Route = createFileRoute('/_authenticated/submissions/')({
  // The marker type makes the router use the optional input type for
  // links, so they stay clean without a search property. The output
  // always carries the default.
  validateSearch: (
    search: SearchSchemaInput & { page?: number },
  ): { page: number } => ({
    page: parsePage(search.page),
  }),
  // The default page stays out of the URL, so links and the first
  // page keep a clean address.
  search: {
    middlewares: [stripSearchParams({ page: 1 })],
  },
  // The page search param drives the loader, so a page change
  // reloads the list.
  loaderDeps: ({ search: { page } }) => ({ page }),
  loader: async ({ deps: { page } }) => {
    const result = await listWorksheets({
      data: {
        page,
        limit: PAGE_SIZE,
        hasSubmissions: true,
        order: 'latest_submission',
      },
    })
    // A page beyond the last page has no rows, so the user cannot
    // reach the data with the buttons. Redirect to the last page.
    if (result && result.worksheets.length === 0 && page > 1) {
      const lastPage = Math.max(1, Math.ceil(result.total / PAGE_SIZE))
      if (page > lastPage) {
        throw redirect({ to: '/submissions', search: { page: lastPage } })
      }
    }
    return result
  },
  component: Submissions,
})

// The created date is a plain ISO prefix. It keeps the server render
// and the client hydration identical, with no locale or zone shift.
function createdDate(worksheet: WorksheetWithSubmissions) {
  return worksheet.createdAt.slice(0, 10)
}

// One table row. The title is the link to the submissions page of
// that worksheet, so each row reaches that page.
function WorksheetRow({ worksheet }: { worksheet: WorksheetWithSubmissions }) {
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
      <td className="px-4 py-2">{worksheet.submissionCount}</td>
      <td className="px-4 py-2">{createdDate(worksheet)}</td>
    </tr>
  )
}

function Submissions() {
  const data: ListWorksheetsResult | null = Route.useLoaderData()
  const { page } = Route.useSearch()
  const navigate = useNavigate()
  // The click handler does not exist before hydration, so the buttons
  // stay disabled until the client code took over.
  const hydrated = useHydrated()
  const worksheets = data?.worksheets ?? []
  // The total counts the worksheets with submissions, not only the
  // rows on this page. With no data the count is unknown, so no
  // number shows.
  const total = data?.total
  const totalPages =
    total === undefined ? 1 : Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <div className="p-8">
      <h1 className="mb-4 text-4xl font-bold">
        Submissions{total === undefined ? '' : ` (${total})`}
      </h1>
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="border-b px-4 py-2">Title</th>
            <th className="border-b px-4 py-2">Submissions</th>
            <th className="border-b px-4 py-2">Created</th>
          </tr>
        </thead>
        <tbody>
          {worksheets.length === 0 ? (
            <tr>
              <td className="px-4 py-2 text-neutral-500" colSpan={3}>
                No submissions yet.
              </td>
            </tr>
          ) : (
            worksheets.map((worksheet) => (
              <WorksheetRow key={worksheet.id} worksheet={worksheet} />
            ))
          )}
        </tbody>
      </table>
      {worksheets.length === 0 ? null : (
        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            className="cursor-pointer rounded px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!hydrated || page <= 1}
            onClick={() =>
              navigate({ to: '/submissions', search: { page: page - 1 } })
            }
          >
            Previous
          </button>
          <span className="px-2 text-sm text-neutral-600">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            className="cursor-pointer rounded px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!hydrated || page >= totalPages}
            onClick={() =>
              navigate({ to: '/submissions', search: { page: page + 1 } })
            }
          >
            Next
          </button>
        </div>
      )}
    </div>
  )
}
