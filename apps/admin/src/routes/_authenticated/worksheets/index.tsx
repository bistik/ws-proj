import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/_authenticated/worksheets/')({
  component: Worksheets,
})

// Placeholder page. The table comes in a separate issue.
function Worksheets() {
  return (
    <div className="p-8">
      <h1 className="text-4xl font-bold">Worksheets</h1>
    </div>
  )
}
