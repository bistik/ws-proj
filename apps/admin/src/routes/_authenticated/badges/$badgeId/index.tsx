import { Link, createFileRoute } from '@tanstack/react-router'

import { getBadge } from '@/server/badges/get-badge'

export const Route = createFileRoute('/_authenticated/badges/$badgeId/')({
  loader: ({ params }) => getBadge({ data: { badgeId: params.badgeId } }),
  component: BadgeDetail,
})

function BadgeDetail() {
  const badge = Route.useLoaderData()

  if (badge.status === 'not-found') {
    return (
      <div className="p-8">
        <h1 className="text-4xl font-bold">Badge not found</h1>
        <p className="mt-2 text-sm text-neutral-500">
          The badge does not exist, was deleted, or belongs to another user.
        </p>
      </div>
    )
  }

  if (badge.status === 'error') {
    return (
      <div className="p-8">
        <h1 className="text-4xl font-bold">Badge</h1>
        <p className="mt-2 text-sm text-destructive">
          Could not load the badge. Try again.
        </p>
      </div>
    )
  }

  const item = badge.badge

  return (
    <div className="p-8">
      <h1 className="text-4xl font-bold">{item.title}</h1>
      <p className="my-4">
        <Link
          to="/badges/$badgeId/edit"
          params={{ badgeId: item.id }}
          className="text-sm font-medium underline"
        >
          Edit badge
        </Link>
      </p>
      <p className="mb-4">
        <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm hover:underline"
        >
          {item.url}
        </a>
      </p>
      <p className="mb-4">
        <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-block"
        >
          <img src={item.url} alt={item.title} className="max-w-full" />
        </a>
      </p>
      <p className="text-sm text-neutral-500">{item.createdAt.slice(0, 10)}</p>
    </div>
  )
}
