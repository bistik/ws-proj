import {
  createFileRoute,
  redirect,
  stripSearchParams,
  useHydrated,
  useNavigate,
} from '@tanstack/react-router'
import type { SearchSchemaInput } from '@tanstack/react-router'

import { pageTitle } from '@/lib/page-title'
import type {
  ListLlmCallsResult,
  LlmCall,
} from '@/server/llm-calls/list-llm-calls'
import { listLlmCalls } from '@/server/llm-calls/list-llm-calls'

// Rows per page on the index.
const PAGE_SIZE = 20

// The page search param. A positive integer, default 1.
function parsePage(raw: unknown) {
  const page = typeof raw === 'number' ? raw : Number(raw)
  return Number.isInteger(page) && page >= 1 ? page : 1
}

// Date-time prefix that is identical on the server and the client.
function dateTime(value: string) {
  return value.slice(0, 16).replace('T', ' ')
}

// Show a dash for a missing nullable value.
function orDash(value: string | number | null) {
  return value === null ? '—' : value
}

export const Route = createFileRoute('/_authenticated/llm-calls/')({
  head: () => ({ meta: [pageTitle('LLM Calls')] }),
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
    const result = await listLlmCalls({
      data: { page, limit: PAGE_SIZE, order: 'desc' },
    })
    // A page beyond the last page has no rows, so redirect to the
    // last page instead of showing an empty table.
    if (result && result.llmCalls.length === 0 && page > 1) {
      const lastPage = Math.max(1, Math.ceil(result.total / PAGE_SIZE))
      if (page > lastPage) {
        throw redirect({ to: '/llm-calls', search: { page: lastPage } })
      }
    }
    return result
  },
  component: LlmCalls,
})

// One read-only table row.
function LlmCallRow({ call }: { call: LlmCall }) {
  return (
    <tr className="border-b">
      <td className="px-4 py-2">{dateTime(call.createdAt)}</td>
      <td className="px-4 py-2">{call.userId}</td>
      <td className="px-4 py-2">{call.kind}</td>
      <td className="px-4 py-2">{call.status}</td>
      <td className="px-4 py-2">{call.model}</td>
      <td className="px-4 py-2">{orDash(call.durationMs)}</td>
      <td className="px-4 py-2">{orDash(call.inputTokens)}</td>
      <td className="px-4 py-2">{orDash(call.outputTokens)}</td>
      <td className="px-4 py-2">{call.worksheetId}</td>
      <td className="px-4 py-2">{call.sourceQuestionId}</td>
      <td className="px-4 py-2">{orDash(call.resultQuestionId)}</td>
    </tr>
  )
}

function LlmCalls() {
  const data: ListLlmCallsResult | null = Route.useLoaderData()
  const { page } = Route.useSearch()
  const navigate = useNavigate()
  // The click handler does not exist before hydration, so the buttons
  // stay disabled until the client code took over.
  const hydrated = useHydrated()
  const calls = data?.llmCalls ?? []
  const total = data?.total
  const totalPages =
    total === undefined ? 1 : Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <div className="p-8">
      <h1 className="mb-4 text-4xl font-bold">
        LLM Calls{total === undefined ? '' : ` (${total})`}
      </h1>
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="border-b px-4 py-2">Created</th>
            <th className="border-b px-4 py-2">User</th>
            <th className="border-b px-4 py-2">Kind</th>
            <th className="border-b px-4 py-2">Status</th>
            <th className="border-b px-4 py-2">Model</th>
            <th className="border-b px-4 py-2">Duration</th>
            <th className="border-b px-4 py-2">Input tokens</th>
            <th className="border-b px-4 py-2">Output tokens</th>
            <th className="border-b px-4 py-2">Worksheet</th>
            <th className="border-b px-4 py-2">Source question</th>
            <th className="border-b px-4 py-2">Result question</th>
          </tr>
        </thead>
        <tbody>
          {calls.length === 0 ? (
            <tr>
              <td className="px-4 py-2 text-neutral-500" colSpan={11}>
                No LLM calls yet.
              </td>
            </tr>
          ) : (
            calls.map((call) => <LlmCallRow key={call.id} call={call} />)
          )}
        </tbody>
      </table>
      {calls.length === 0 ? null : (
        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            className="cursor-pointer rounded px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!hydrated || page <= 1}
            onClick={() =>
              navigate({ to: '/llm-calls', search: { page: page - 1 } })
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
              navigate({ to: '/llm-calls', search: { page: page + 1 } })
            }
          >
            Next
          </button>
        </div>
      )}
    </div>
  )
}
