import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/_authenticated/tracks/$trackId/')({
  component: ViewTrack,
})

// Placeholder. The single track page comes with a later issue.
function ViewTrack() {
  return (
    <div className="p-8">
      <h1 className="mb-4 text-4xl font-bold">View track</h1>
      <p className="text-sm text-neutral-500">
        The track view is not implemented yet.
      </p>
    </div>
  )
}
