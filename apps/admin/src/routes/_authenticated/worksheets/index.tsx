import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { isoDatePrefix } from '@/lib/date'
import type { Worksheet } from '@/server/worksheets/get-worksheet'
import { copyWorksheet } from '@/server/worksheets/copy-worksheet'
import { listWorksheets } from '@/server/worksheets/list-worksheets'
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
function WorksheetRow({ worksheet }: { worksheet: Worksheet }) {
  const router = useRouter()
  const [copying, setCopying] = useState(false)

  async function handleCopy() {
    // Ignore a second copy while the first request is in flight.
    if (copying) return
    setCopying(true)
    try {
      const result = await copyWorksheet({
        data: { worksheetId: worksheet.id },
      })
      if (result.status === 'ok') {
        toast.success('Worksheet copied')
        await router.invalidate()
        return
      }
      toast.error(result.message ?? 'Copy worksheet failed. Try again.')
    } catch (error) {
      console.error('copy worksheet failed: the request threw', error)
      toast.error('Copy worksheet failed. Try again.')
    } finally {
      setCopying(false)
    }
  }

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
      <td className="px-4 py-2">{isoDatePrefix(worksheet.createdAt)}</td>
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
            <DropdownMenuItem
              onSelect={() => void handleCopy()}
              disabled={copying}
            >
              Copy worksheet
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
