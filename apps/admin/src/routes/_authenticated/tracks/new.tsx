import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/_authenticated/tracks/new')({
  component: NewTrack,
})

// Placeholder. The create form comes with a later issue.
function NewTrack() {
  return (
    <div className="p-8">
      <h1 className="mb-4 text-4xl font-bold">Add track</h1>
      <p className="text-sm text-neutral-500">
        Track creation is not implemented yet.
      </p>
    </div>
  )
}
