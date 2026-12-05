import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/_authenticated/worksheets/new')({
  component: NewWorksheet,
})

// Placeholder page. The create form comes in a separate issue.
function NewWorksheet() {
  return (
    <div className="p-8">
      <h1 className="text-4xl font-bold">New worksheet</h1>
    </div>
  )
}
