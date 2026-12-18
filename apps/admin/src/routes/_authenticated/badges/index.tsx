import { Link, createFileRoute } from '@tanstack/react-router'

import type { Badge } from '@/server/badges/list-badges'
import { listBadges } from '@/server/badges/list-badges'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

export const Route = createFileRoute('/_authenticated/badges/')({
  // Page 1, up to 100 rows, newest first, like the units index.
  loader: () => listBadges({ data: { page: 1, limit: 100, order: 'desc' } }),
  component: Badges,
})

// The created date is a plain ISO prefix. It keeps the server render
// and the client hydration identical, with no locale or zone shift.
function createdDate(badge: Badge) {
  return badge.createdAt.slice(0, 10)
}

// One table row. The Actions menu holds the view link and the edit
// link. Delete comes with a later issue.
function BadgeRow({ badge }: { badge: Badge }) {
  return (
    <tr className="border-b">
      <td className="px-4 py-2">
        <Link
          to="/badges/$badgeId"
          params={{ badgeId: badge.id }}
          className="hover:underline"
        >
          {badge.title}
        </Link>
      </td>
      <td className="px-4 py-2">
        <Link
          to={badge.url}
          target="_blank"
          rel="noopener noreferrer"
          className="hover:underline"
        >
          {badge.url}
        </Link>
      </td>
      <td className="px-4 py-2">{createdDate(badge)}</td>
      <td className="px-4 py-2">
        {/* The actions menu is a shadcn dropdown like the units
        table, so it opens only after hydration. */}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger
            aria-label="Actions"
            className="cursor-pointer rounded px-2 py-1 text-sm hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            ⋯
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40">
            <DropdownMenuItem asChild>
              <Link to="/badges/$badgeId/edit" params={{ badgeId: badge.id }}>
                Edit
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link to="/badges/$badgeId" params={{ badgeId: badge.id }}>
                View
              </Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
    </tr>
  )
}

function Badges() {
  const data = Route.useLoaderData()
  const badges = data?.badges ?? []

  return (
    <div className="p-8">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-4xl font-bold">Badges</h1>
        <Link
          to="/badges/new"
          className="text-sm font-medium text-neutral-600 hover:text-neutral-900"
        >
          Add badge
        </Link>
      </div>
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="border-b px-4 py-2">Title</th>
            <th className="border-b px-4 py-2">URL</th>
            <th className="border-b px-4 py-2">Created</th>
            <th className="border-b px-4 py-2">Actions</th>
          </tr>
        </thead>
        <tbody>
          {badges.length === 0 ? (
            <tr>
              <td className="px-4 py-2 text-neutral-500" colSpan={4}>
                No badges yet.{' '}
                <Link to="/badges/new" className="underline">
                  Add badge
                </Link>
              </td>
            </tr>
          ) : (
            badges.map((badge) => <BadgeRow key={badge.id} badge={badge} />)
          )}
        </tbody>
      </table>
    </div>
  )
}
