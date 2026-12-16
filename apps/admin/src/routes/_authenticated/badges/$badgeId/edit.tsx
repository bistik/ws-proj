import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/_authenticated/badges/$badgeId/edit')({
  component: EditBadge,
})

// Placeholder. The edit form comes with a later issue.
function EditBadge() {
  return (
    <div className="p-8">
      <h1 className="mb-4 text-4xl font-bold">Edit badge</h1>
      <p className="text-sm text-neutral-500">
        Badge editing is not implemented yet.
      </p>
    </div>
  )
}
