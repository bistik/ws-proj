import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/_authenticated/badges/new')({
  component: NewBadge,
})

// Placeholder. The create form comes with a later issue.
function NewBadge() {
  return (
    <div className="p-8">
      <h1 className="mb-4 text-4xl font-bold">Add badge</h1>
      <p className="text-sm text-neutral-500">
        Badge creation is not implemented yet.
      </p>
    </div>
  )
}
