import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute(
  '/_authenticated/worksheets/$worksheetId/edit',
)({
  component: EditWorksheet,
})

// Placeholder page. The edit form comes in a separate issue.
function EditWorksheet() {
  return (
    <div className="p-8">
      <h1 className="text-4xl font-bold">Edit worksheet</h1>
    </div>
  )
}
