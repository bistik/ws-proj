import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute(
  '/_authenticated/worksheets/$worksheetId/questions/$questionId',
)({
  component: QuestionView,
})

// Placeholder page. The question view comes in a separate issue.
function QuestionView() {
  return (
    <div className="p-8">
      <h1 className="text-4xl font-bold">Question</h1>
    </div>
  )
}
