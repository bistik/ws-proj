import { createFileRoute } from '@tanstack/react-router'

import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute('/_authenticated/tracks/$trackId/edit')({
  head: () => ({ meta: [pageTitle('Tracks')] }),
  component: EditTrack,
})

// Placeholder. The edit form comes with a later issue.
function EditTrack() {
  return (
    <div className="p-8">
      <h1 className="mb-4 text-4xl font-bold">Edit track</h1>
      <p className="text-sm text-neutral-500">
        Track editing is not implemented yet.
      </p>
    </div>
  )
}
