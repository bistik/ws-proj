import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { StatusPage } from '@/components/ui/status-page'
import { isoDatePrefix } from '@/lib/date'
import { getUnit } from '@/server/units/get-unit'
import { listUnitWorksheets } from '@/server/worksheets/list-unit-worksheets'
import { copyWorksheet } from '@/server/worksheets/copy-worksheet'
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

// One worksheet row. The Actions menu holds the edit link and the
// copy action, like the worksheets index.
function UnitWorksheetRow({ worksheet }: { worksheet: Worksheet }) {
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
      <td className="px-4 py-2">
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
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
    </tr>
  )
}

function UnitDetail() {
  const { unit, worksheets } = Route.useLoaderData()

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
            <th className="border-b px-4 py-2">Title</th>
            <th className="border-b px-4 py-2">Is Published?</th>
            <th className="border-b px-4 py-2">Created</th>
            <th className="border-b px-4 py-2">Actions</th>
          </tr>
        </thead>
        <tbody>
          {items.length === 0 ? (
            <tr>
              <td className="px-4 py-2 text-neutral-500" colSpan={4}>
                No worksheets in this unit yet.
              </td>
            </tr>
          ) : (
            items.map((worksheet) => (
              <UnitWorksheetRow key={worksheet.id} worksheet={worksheet} />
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
