import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute(
  '/_authenticated/worksheets/$worksheetId/',
)({
  component: Worksheet,
})

// Placeholder page. The worksheet detail page comes in a separate
// issue.
function Worksheet() {
  return (
    <div className="p-8">
      <h1 className="text-4xl font-bold">Worksheet</h1>
    </div>
  )
}
