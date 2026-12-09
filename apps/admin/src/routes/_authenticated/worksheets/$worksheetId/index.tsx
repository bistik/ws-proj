import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import type { MouseEvent } from 'react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { getWorksheet } from '@/server/worksheets/get-worksheet'
import { listQuestions } from '@/server/questions/list-questions'
import { deleteQuestion } from '@/server/questions/delete-question'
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

export const Route = createFileRoute(
  '/_authenticated/worksheets/$worksheetId/',
)({
  loader: async ({ params }) => {
    const worksheet = await getWorksheet({
      data: { worksheetId: params.worksheetId },
    })
    // An unknown or foreign worksheet shows the not-found state, so
    // the questions call is not needed for it.
    if (worksheet.status !== 'ok') {
      return { worksheet, questions: { status: 'error' as const } }
    }
    const questions = await listQuestions({
      data: { worksheetId: params.worksheetId },
    })
    return { worksheet, questions }
  },
  component: Worksheet,
})

// The question type label for the table. The API value uses
// underscores, like short_text.
function questionTypeLabel(question: Question) {
  return question.questionType.replaceAll('_', ' ')
}

// One table row. The prompt text links to the question view page and
// the Actions menu holds the edit link and the delete action. Both
// hide while the worksheet is published, because the API rejects it.
function QuestionRow({
  worksheetId,
  question,
  isPublished,
}: {
  worksheetId: string
  question: Question
  isPublished: boolean
}) {
  const router = useRouter()
  const menuRef = useRef<HTMLDetailsElement>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  function openConfirm() {
    if (menuRef.current) menuRef.current.open = false
    setConfirmOpen(true)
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
      <td className="px-4 py-2">{question.points}</td>
      <td className="px-4 py-2">
        {/* The actions menu is a details/summary pair like the
        worksheets table, so the links work before hydration. */}
        <details ref={menuRef} data-actions-menu className="relative inline-block">
          <summary
            role="button"
            aria-label="Actions"
            className="cursor-pointer list-none rounded px-2 py-1 text-sm hover:bg-neutral-100"
          >
            ⋯
          </summary>
          <div
            role="menu"
            className="absolute right-0 z-10 mt-1 w-40 rounded-md border bg-white p-1 text-left shadow-lg"
          >
            {/* The API rejects question changes while the worksheet is
            published, so the link shows only for a draft. */}
            {!isPublished ? (
              <Link
                role="menuitem"
                to="/worksheets/$worksheetId/questions/$questionId/edit"
                params={{ worksheetId, questionId: question.id }}
                className="block rounded px-2 py-1 text-sm text-neutral-900 hover:bg-neutral-100"
              >
                Edit question
              </Link>
            ) : null}
            {!isPublished ? (
              <button
                role="menuitem"
                type="button"
                onClick={openConfirm}
                className="block w-full rounded px-2 py-1 text-left text-sm text-neutral-900 hover:bg-neutral-100"
              >
                Delete question
              </button>
            ) : null}
          </div>
        </details>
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
  const { worksheet, questions } = Route.useLoaderData()

  if (worksheet.status === 'not-found') {
    return (
      <div className="p-8">
        <h1 className="text-4xl font-bold">Worksheet not found</h1>
        <p className="mt-2 text-sm text-neutral-500">
          The worksheet does not exist, was deleted, or belongs to another user.
        </p>
      </div>
    )
  }

  if (worksheet.status === 'error') {
    return (
      <div className="p-8">
        <h1 className="text-4xl font-bold">Worksheet</h1>
        <p className="mt-2 text-sm text-destructive">
          Could not load the worksheet. Try again.
        </p>
      </div>
    )
  }

  // An error of the question list shows an empty table. The page must
  // not crash on it.
  const items = questions.status === 'ok' ? questions.questions : []

  return (
    <div className="p-8">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-4xl font-bold">{worksheet.worksheet.title}</h1>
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
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="border-b px-4 py-2">Position</th>
            <th className="border-b px-4 py-2">Prompt</th>
            <th className="border-b px-4 py-2">Type</th>
            <th className="border-b px-4 py-2">Points</th>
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
            items.map((question) => (
              <QuestionRow
                key={question.id}
                worksheetId={worksheetId}
                question={question}
                isPublished={worksheet.worksheet.isPublished}
              />
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}
