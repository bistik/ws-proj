import { Link, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { copyWorksheet } from '@/server/worksheets/copy-worksheet'
import type { Worksheet } from '@/server/worksheets/get-worksheet'

// Actions menu of one worksheet row. It shows the copy result as a
// toast and reloads the page data on success.
export function WorksheetRowActions({
  worksheet,
  showAddQuestion = false,
}: {
  worksheet: Worksheet
  showAddQuestion?: boolean
}) {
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
          className="text-[color:var(--lagoon-deep)]! focus:text-[#246f76]! hover:text-[#246f76]! data-[highlighted]:text-[#246f76]!"
        >
          Copy worksheet
        </DropdownMenuItem>
        {/* The API rejects question changes while the worksheet is
        published, so the link shows only for a draft. */}
        {showAddQuestion && !worksheet.isPublished ? (
          <DropdownMenuItem
            asChild
            className="text-[color:var(--lagoon-deep)]! focus:text-[#246f76]! hover:text-[#246f76]! data-[highlighted]:text-[#246f76]!"
          >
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
  )
}
