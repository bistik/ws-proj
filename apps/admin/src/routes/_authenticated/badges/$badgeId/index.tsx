import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/_authenticated/badges/$badgeId/')({
  component: BadgeDetail,
})

// Placeholder. The badge view comes with a later issue.
function BadgeDetail() {
  return (
    <div className="p-8">
      <h1 className="mb-4 text-4xl font-bold">View badge</h1>
      <p className="text-sm text-neutral-500">
        The badge view is not implemented yet.
      </p>
    </div>
  )
}
