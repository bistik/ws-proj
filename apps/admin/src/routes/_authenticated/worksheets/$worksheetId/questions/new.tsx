import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute(
  '/_authenticated/worksheets/$worksheetId/questions/new',
)({
  component: NewQuestion,
})

// Placeholder page. The add-question form comes in a separate issue.
function NewQuestion() {
  return (
    <div className="p-8">
      <h1 className="text-4xl font-bold">Add question</h1>
    </div>
  )
}
