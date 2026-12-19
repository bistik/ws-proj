import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute(
  '/_authenticated/tracks/$trackId/assignments/new',
)({
  component: NewTrackAssignment,
})

// Placeholder. The assignment form comes with a later issue.
function NewTrackAssignment() {
  return (
    <div className="p-8">
      <h1 className="mb-4 text-4xl font-bold">Add assignment</h1>
      <p className="text-sm text-neutral-500">
        Assignment creation is not implemented yet.
      </p>
    </div>
  )
}
