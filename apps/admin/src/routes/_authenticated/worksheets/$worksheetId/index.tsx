import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import type { MouseEvent } from 'react'
import { useState } from 'react'
import { toast } from 'sonner'

import { getUnit } from '@/server/units/get-unit'
import { getWorksheet } from '@/server/worksheets/get-worksheet'
import { listQuestions } from '@/server/questions/list-questions'
import { deleteQuestion } from '@/server/questions/delete-question'
import { copyQuestion } from '@/server/questions/copy-question'
import { moveQuestion } from '@/server/questions/move-question'
import type { Question } from '@/server/questions/create-short-text-question'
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
import { StatusPage } from '@/components/ui/status-page'
import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute(
  '/_authenticated/worksheets/$worksheetId/',
)({
  head: () => ({ meta: [pageTitle('Worksheets')] }),
  loader: async ({ params }) => {
    const worksheet = await getWorksheet({
      data: { worksheetId: params.worksheetId },
    })
    // An unknown or foreign worksheet shows the not-found state, so
    // the questions call is not needed for it.
    if (worksheet.status !== 'ok') {
      return {
        worksheet,
        questions: { status: 'error' as const },
        unit: null,
        unitError: false,
      }
    }
    // The questions and the unit depend only on the worksheet result,
    // so the two calls run together to cut the page-load latency.
    // A soft-deleted unit answers 404 and shows the no-unit crumb.
    const unitId = worksheet.worksheet.unitId
    const [questions, unitResult] = await Promise.all([
      listQuestions({
        data: { worksheetId: params.worksheetId },
      }),
      unitId != null ? getUnit({ data: { unitId } }) : null,
    ])
    const unit =
      unitResult != null && unitResult.status === 'ok' ? unitResult.unit : null
    const unitError = unitResult?.status === 'error'
    return { worksheet, questions, unit, unitError }
  },
  component: Worksheet,
})

// The question type label for the table. The API value uses
// underscores, like short_text.
function questionTypeLabel(question: Question) {
  return question.questionType.replaceAll('_', ' ')
}

// One table row. The prompt text links to the question view page and
// the Actions menu holds the edit, move, copy, and delete actions.
// They hide while the worksheet is published.
function QuestionRow({
  worksheetId,
  question,
  isPublished,
  canMoveUp,
  canMoveDown,
}: {
  worksheetId: string
  question: Question
  isPublished: boolean
  canMoveUp: boolean
  canMoveDown: boolean
}) {
  const router = useRouter()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [copying, setCopying] = useState(false)
  const [moving, setMoving] = useState<'up' | 'down' | null>(null)

  function openConfirm() {
    // Selecting the item already closes the menu.
    setConfirmOpen(true)
  }

  async function handleCopy() {
    // Ignore a second copy while the first request is in flight.
    if (copying) return
    setCopying(true)
    try {
      const result = await copyQuestion({
        data: { worksheetId, questionId: question.id },
      })
      if (result.status === 'ok') {
        toast.success('Question copied')
        await router.invalidate()
        return
      }
      toast.error(result.message ?? 'Copy question failed. Try again.')
    } catch (error) {
      // A transport failure also ends the attempt. Show the retry wording.
      console.error('copy question failed: the request threw', error)
      toast.error('Copy question failed. Try again.')
    } finally {
      setCopying(false)
    }
  }

  async function handleMove(direction: 'up' | 'down') {
    // Ignore a second move while the first request is in flight.
    if (moving) return
    setMoving(direction)
    try {
      const result = await moveQuestion({
        data: { worksheetId, questionId: question.id, direction },
      })
      if (result.status === 'ok') {
        toast.success(
          direction === 'up' ? 'Question moved up' : 'Question moved down',
        )
        await router.invalidate()
        return
      }
      toast.error(result.message ?? 'Move question failed. Try again.')
    } catch (error) {
      console.error('move question failed: the request threw', error)
      toast.error('Move question failed. Try again.')
    } finally {
      setMoving(null)
    }
  }

  async function handleDelete(event: MouseEvent<HTMLButtonElement>) {
    // Keep the dialog open until the request answers, so a second
    // confirm cannot hit an already deleted question.
    event.preventDefault()
    setDeleting(true)
    const result = await deleteQuestion({
      data: { worksheetId, questionId: question.id },
    })
    setConfirmOpen(false)
    setDeleting(false)
    if (result.status === 'ok') {
      toast.success('Question deleted')
      // The list comes from the loader, so a refetch removes the row.
      await router.invalidate()
      return
    }
    toast.error(result.message ?? 'Delete question failed. Try again.')
  }

  return (
    <tr className="border-b">
      <td className="px-4 py-2">{question.position}</td>
      <td className="px-4 py-2">
        <Link
          to="/worksheets/$worksheetId/questions/$questionId"
          params={{ worksheetId, questionId: question.id }}
          className="hover:underline"
        >
          {question.promptText ?? 'Untitled question'}
        </Link>
      </td>
      <td className="px-4 py-2">{questionTypeLabel(question)}</td>
      <td className="px-4 py-2">
        {/* The actions menu is a shadcn dropdown like the worksheets
        table, so it opens only after hydration. */}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger
            aria-label="Actions"
            className="cursor-pointer rounded px-2 py-1 text-sm hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            ⋯
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40">
            {/* The API rejects question changes while the worksheet is
            published, so these actions show only for a draft. */}
            {!isPublished ? (
              <DropdownMenuItem
                asChild
                className="text-[color:var(--lagoon-deep)]! focus:text-[#246f76]! hover:text-[#246f76]! data-[highlighted]:text-[#246f76]!"
              >
                <Link
                  to="/worksheets/$worksheetId/questions/$questionId/edit"
                  params={{ worksheetId, questionId: question.id }}
                >
                  Edit question
                </Link>
              </DropdownMenuItem>
            ) : null}
            {!isPublished && canMoveUp ? (
              <DropdownMenuItem
                onSelect={() => void handleMove('up')}
                disabled={moving === 'up'}
                className="text-[color:var(--lagoon-deep)]! focus:text-[#246f76]! hover:text-[#246f76]! data-[highlighted]:text-[#246f76]!"
              >
                Move up
              </DropdownMenuItem>
            ) : null}
            {!isPublished && canMoveDown ? (
              <DropdownMenuItem
                onSelect={() => void handleMove('down')}
                disabled={moving === 'down'}
                className="text-[color:var(--lagoon-deep)]! focus:text-[#246f76]! hover:text-[#246f76]! data-[highlighted]:text-[#246f76]!"
              >
                Move down
              </DropdownMenuItem>
            ) : null}
            {!isPublished ? (
              <DropdownMenuItem
                onSelect={() => void handleCopy()}
                disabled={copying}
                className="text-[color:var(--lagoon-deep)]! focus:text-[#246f76]! hover:text-[#246f76]! data-[highlighted]:text-[#246f76]!"
              >
                Copy question
              </DropdownMenuItem>
            ) : null}
            {!isPublished ? (
              <DropdownMenuItem
                onSelect={openConfirm}
                className="text-[color:var(--lagoon-deep)]! focus:text-[#246f76]! hover:text-[#246f76]! data-[highlighted]:text-[#246f76]!"
              >
                Delete question
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
        <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete question?</AlertDialogTitle>
              <AlertDialogDescription>
                Delete “{question.promptText ?? 'Untitled question'}”? This
                cannot be undone.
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

function Worksheet() {
  const { worksheetId } = Route.useParams()
  const { worksheet, questions, unit, unitError } = Route.useLoaderData()

  if (worksheet.status === 'not-found') {
    return (
      <StatusPage
        title="Worksheet not found"
        description="The worksheet does not exist, was deleted, or belongs to another user."
        status="not-found"
      />
    )
  }

  if (worksheet.status === 'error') {
    return (
      <StatusPage
        title="Worksheet"
        description="Could not load the worksheet. Try again."
        status="error"
      />
    )
  }

  // An error of the question list shows an empty table. The page must
  // not crash on it.
  const items = questions.status === 'ok' ? questions.questions : []

  return (
    <div className="p-8">
      {/* A missing unit shows a plain no-unit crumb without links.
      A unit fetch error omits the unit part of the crumb. */}
      <nav aria-label="Breadcrumb" className="mb-4 text-sm text-neutral-500">
        {unit ? (
          <>
            {unit.trackId != null && unit.trackTitle != null ? (
              <Link
                to="/tracks/$trackId"
                params={{ trackId: unit.trackId }}
                className="hover:underline"
              >
                {unit.trackTitle}
              </Link>
            ) : (
              <span>(No Track)</span>
            )}
            <span className="mx-1.5">/</span>
            <Link
              to="/units/$unitId"
              params={{ unitId: unit.id }}
              className="hover:underline"
            >
              {unit.title}
            </Link>
            <span className="mx-1.5">/</span>
          </>
        ) : unitError ? null : (
          <>
            <span>(No Unit assigned to)</span>
            <span className="mx-1.5">/</span>
          </>
        )}
        <span>{worksheet.worksheet.title}</span>
      </nav>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-4xl font-bold">{worksheet.worksheet.title}</h1>
        <div className="flex items-center gap-4">
          <Link
            to="/worksheets/$worksheetId/edit"
            params={{ worksheetId }}
            className="text-sm font-medium text-neutral-600 hover:text-neutral-900"
          >
            Edit worksheet
          </Link>
          {/* The API rejects question creation while the worksheet is
          published, so the link shows only for a draft. */}
          {!worksheet.worksheet.isPublished ? (
            <Link
              to="/worksheets/$worksheetId/questions/new"
              params={{ worksheetId }}
              className="text-sm font-medium text-neutral-600 hover:text-neutral-900"
            >
              Add question
            </Link>
          ) : null}
        </div>
      </div>
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="border-b px-4 py-2">Position</th>
            <th className="border-b px-4 py-2">Prompt</th>
            <th className="border-b px-4 py-2">Type</th>
            <th className="border-b px-4 py-2">Action</th>
          </tr>
        </thead>
        <tbody>
          {items.length === 0 ? (
            <tr>
              <td className="px-4 py-2 text-neutral-500" colSpan={5}>
                No questions yet.
              </td>
            </tr>
          ) : (
            items.map((question, index) => (
              <QuestionRow
                key={question.id}
                worksheetId={worksheetId}
                question={question}
                isPublished={worksheet.worksheet.isPublished}
                canMoveUp={index > 0}
                canMoveDown={index < items.length - 1}
              />
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}
