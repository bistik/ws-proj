import { Link, createFileRoute } from '@tanstack/react-router'

import { isoDatePrefix } from '@/lib/date'
import type { TrackWithUnits } from '@/server/tracks/list-tracks'
import { listTracks } from '@/server/tracks/list-tracks'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute('/_authenticated/tracks/')({
  head: () => ({ meta: [pageTitle('Tracks')] }),
  // Page 1, up to 100 rows, newest first, like the units index.
  loader: () => listTracks({ data: { page: 1, limit: 100, order: 'desc' } }),
  component: Tracks,
})

// One table row. The Actions menu holds the view link and the edit
// link. Delete comes with a later issue.
function TrackRow({ track }: { track: TrackWithUnits }) {
  return (
    <tr className="border-b">
      <td className="px-4 py-2">
        <Link
          to="/tracks/$trackId"
          params={{ trackId: track.id }}
          className="hover:underline"
        >
          {track.title}
        </Link>
      </td>
      <td className="px-4 py-2">{track.unitCount}</td>
      <td className="px-4 py-2">
        <div>{track.ownerName}</div>
        <div className="text-neutral-500">{track.ownerEmail}</div>
      </td>
      <td className="px-4 py-2">{track.isPrimary ? 'Yes' : null}</td>
      <td className="px-4 py-2">{isoDatePrefix(track.createdAt)}</td>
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
            <DropdownMenuItem
              asChild
              className="text-[color:var(--lagoon-deep)]! focus:text-[#246f76]! hover:text-[#246f76]! data-[highlighted]:text-[#246f76]!"
            >
              <Link to="/tracks/$trackId/edit" params={{ trackId: track.id }}>
                Edit
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem
              asChild
              className="text-[color:var(--lagoon-deep)]! focus:text-[#246f76]! hover:text-[#246f76]! data-[highlighted]:text-[#246f76]!"
            >
              <Link to="/tracks/$trackId" params={{ trackId: track.id }}>
                View
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem
              asChild
              className="text-[color:var(--lagoon-deep)]! focus:text-[#246f76]! hover:text-[#246f76]! data-[highlighted]:text-[#246f76]!"
            >
              <Link
                to="/tracks/$trackId/assignments"
                params={{ trackId: track.id }}
              >
                Assignments
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem
              asChild
              className="text-[color:var(--lagoon-deep)]! focus:text-[#246f76]! hover:text-[#246f76]! data-[highlighted]:text-[#246f76]!"
            >
              <Link
                to="/tracks/$trackId/assignments/new"
                params={{ trackId: track.id }}
              >
                Add assignment
              </Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </td>
    </tr>
  )
}

function Tracks() {
  const data = Route.useLoaderData()
  const tracks = data?.tracks ?? []

  return (
    <div className="p-8">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-4xl font-bold">Tracks</h1>
        <Link
          to="/tracks/new"
          className="text-sm font-medium text-neutral-600 hover:text-neutral-900"
        >
          Add track
        </Link>
      </div>
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="border-b px-4 py-2">Title</th>
            <th className="border-b px-4 py-2">Units</th>
            <th className="border-b px-4 py-2">Owner</th>
            <th className="border-b px-4 py-2">Primary</th>
            <th className="border-b px-4 py-2">Created</th>
            <th className="border-b px-4 py-2">Actions</th>
          </tr>
        </thead>
        <tbody>
          {tracks.length === 0 ? (
            <tr>
              <td className="px-4 py-2 text-neutral-500" colSpan={6}>
                No tracks yet.{' '}
                <Link to="/tracks/new" className="underline">
                  Add track
                </Link>
              </td>
            </tr>
          ) : (
            tracks.map((track) => <TrackRow key={track.id} track={track} />)
          )}
        </tbody>
      </table>
    </div>
  )
}
