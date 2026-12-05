import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/_authenticated/submissions/')({
  component: Submissions,
})

// Placeholder page. The table comes in a separate issue.
function Submissions() {
  return (
    <div className="p-8">
      <h1 className="text-4xl font-bold">Submissions</h1>
    </div>
  )
}
