import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute(
  '/_authenticated/worksheets/$worksheetId/questions/$questionId/edit',
)({
  component: EditQuestion,
})

// Placeholder page. The edit form comes in a separate issue.
function EditQuestion() {
  return (
    <div className="p-8">
      <h1 className="text-4xl font-bold">Edit question</h1>
    </div>
  )
}
