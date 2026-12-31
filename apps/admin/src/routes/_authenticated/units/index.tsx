import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import type { MouseEvent } from 'react'
import { useState } from 'react'
import { toast } from 'sonner'

import { isoDatePrefix } from '@/lib/date'
import type { UnitWithWorksheets } from '@/server/units/list-units'
import { listUnits } from '@/server/units/list-units'
import { deleteUnit } from '@/server/units/delete-unit'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute('/_authenticated/units/')({
  head: () => ({ meta: [pageTitle('Units')] }),
  // Page 1, up to 100 rows, newest first, like the worksheets index.
  loader: () => listUnits({ data: { page: 1, limit: 100, order: 'desc' } }),
  component: Units,
})

// One table row. The Actions menu holds the edit link and the
// delete action, like the questions table.
function UnitRow({ unit }: { unit: UnitWithWorksheets }) {
  const router = useRouter()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  function openConfirm() {
    // Selecting the item already closes the menu.
    setConfirmOpen(true)
  }

  async function handleDelete(event: MouseEvent<HTMLButtonElement>) {
    // Keep the dialog open until the request answers, so a second
    // confirm cannot hit an already deleted unit.
    event.preventDefault()
    setDeleting(true)
    try {
      const result = await deleteUnit({ data: { unitId: unit.id } })
      setConfirmOpen(false)
      setDeleting(false)
      if (result.status === 'ok') {
        toast.success('Unit deleted')
        // The list comes from the loader, so a refetch removes the row.
        await router.invalidate()
        return
      }
      toast.error(result.message ?? 'Delete unit failed. Try again.')
    } catch (error) {
      // A transport failure also ends the attempt. Close the dialog
      // and unblock the button, then show the retry wording.
      console.error('delete unit failed: the request threw', error)
      setConfirmOpen(false)
      setDeleting(false)
      toast.error('Delete unit failed. Try again.')
    }
  }

  return (
    <tr className="border-b">
      <td className="px-4 py-2">
        <Link
          to="/units/$unitId"
          params={{ unitId: unit.id }}
          className="hover:underline"
        >
          {unit.title}
        </Link>
      </td>
      <td className="px-4 py-2">
        {unit.trackId && unit.trackTitle ? (
          <Link
            to="/tracks/$trackId"
            params={{ trackId: unit.trackId }}
            className="hover:underline"
          >
            {unit.trackTitle}
          </Link>
        ) : null}
      </td>
      <td className="px-4 py-2">{unit.worksheetCount}</td>
      <td className="px-4 py-2">
        <div>{unit.ownerName}</div>
        <div className="text-neutral-500">{unit.ownerEmail}</div>
      </td>
      <td className="px-4 py-2">{isoDatePrefix(unit.createdAt)}</td>
      <td className="px-4 py-2">
        {/* The actions menu is a shadcn dropdown like the questions
        table, so it opens only after hydration. */}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger
            aria-label="Actions"
            className="cursor-pointer rounded px-2 py-1 text-sm hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            ⋯
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40">
            <DropdownMenuItem
              asChild
              className="text-[color:var(--lagoon-deep)]! focus:text-[#246f76]! hover:text-[#246f76]! data-[highlighted]:text-[#246f76]!"
            >
              <Link to="/units/$unitId/edit" params={{ unitId: unit.id }}>
                Edit unit
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={openConfirm}
              className="text-[color:var(--lagoon-deep)]! focus:text-[#246f76]! hover:text-[#246f76]! data-[highlighted]:text-[#246f76]!"
            >
              Delete unit
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete unit?</AlertDialogTitle>
              <AlertDialogDescription>
                {unit.worksheetCount > 0
                  ? `Delete “${unit.title}”? ${unit.worksheetCount} ${
                      unit.worksheetCount === 1 ? 'worksheet' : 'worksheets'
                    } will have no unit.`
                  : `Delete “${unit.title}”? This cannot be undone.`}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={handleDelete} disabled={deleting}>
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </td>
    </tr>
  )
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
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="border-b px-4 py-2">Title</th>
            <th className="border-b px-4 py-2">Track</th>
            <th className="border-b px-4 py-2">Worksheets</th>
            <th className="border-b px-4 py-2">Owner</th>
            <th className="border-b px-4 py-2">Created</th>
            <th className="border-b px-4 py-2">Actions</th>
          </tr>
        </thead>
        <tbody>
          {units.length === 0 ? (
            <tr>
              <td className="px-4 py-2 text-neutral-500" colSpan={6}>
                No units yet.
              </td>
            </tr>
          ) : (
            units.map((unit) => <UnitRow key={unit.id} unit={unit} />)
          )}
        </tbody>
      </table>
    </div>
  )
}
