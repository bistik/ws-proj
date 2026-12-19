import { Link, createFileRoute } from '@tanstack/react-router'

import { StatusPage } from '@/components/ui/status-page'
import { getTrack } from '@/server/tracks/get-track'
import { listTrackAssignments } from '@/server/tracks/list-track-assignments'
import type { TrackAssignmentWithUser } from '@/server/tracks/list-track-assignments'

export const Route = createFileRoute(
  '/_authenticated/tracks/$trackId/assignments/',
)({
  loader: async ({ params }) => {
    const track = await getTrack({ data: { trackId: params.trackId } })
    // An unknown or foreign track shows the not-found state, so the
    // assignment call is not needed for it.
    if (track.status !== 'ok') {
      return { track, assignments: null }
    }
    const assignments = await listTrackAssignments({
      data: {
        trackId: params.trackId,
        page: 1,
        limit: 100,
        order: 'desc',
      },
    })
    return { track, assignments }
  },
  component: TrackAssignments,
})

// The created date is a plain ISO prefix. It keeps the server render
// and the client hydration identical, with no locale or zone shift.
function createdDate(assignment: TrackAssignmentWithUser) {
  return assignment.createdAt.slice(0, 10)
}

function TrackAssignments() {
  const { track, assignments } = Route.useLoaderData()

  if (track.status === 'not-found') {
    return (
      <StatusPage
        title="Track not found"
        description="The track does not exist, was deleted, or belongs to another user."
        status="not-found"
      />
    )
  }

  if (track.status === 'error') {
    return (
      <StatusPage
        title="Track"
        description="Could not load the track. Try again."
        status="error"
      />
    )
  }

  // A failed assignment list shows its own message. It must not read
  // as an empty list.
  if (assignments == null) {
    return (
      <div className="p-8">
        <h1 className="mb-4 text-4xl font-bold">{track.track.title}</h1>
        <p className="text-sm text-destructive">
          Could not load the assignments. Try again.
        </p>
      </div>
    )
  }

  const items = assignments.assignments
  // The total counts every assignment of the track, not only the rows
  // on this page.
  const hidden = assignments.total - items.length

  return (
    <div className="p-8">
      <nav aria-label="Breadcrumb" className="mb-4 text-sm text-neutral-500">
        <Link to="/tracks" className="hover:underline">
          Tracks
        </Link>
        <span className="mx-1.5">/</span>
        <span>Assignments</span>
      </nav>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-4xl font-bold">Assignments</h1>
        <Link
          to="/tracks/$trackId/assignments/new"
          params={{ trackId: track.track.id }}
          className="text-sm font-medium underline"
        >
          Assign user to this track
        </Link>
      </div>
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="border-b px-4 py-2">User</th>
            <th className="border-b px-4 py-2">Active</th>
            <th className="border-b px-4 py-2">Created</th>
          </tr>
        </thead>
        <tbody>
          {items.length === 0 ? (
            <tr>
              <td className="px-4 py-2 text-neutral-500" colSpan={3}>
                No users assigned to this track yet.
              </td>
            </tr>
          ) : (
            items.map((assignment) => (
              <tr key={assignment.id} className="border-b">
                <td className="px-4 py-2">
                  {assignment.userName && assignment.userEmail ? (
                    <>
                      <span>{assignment.userName}</span>{' '}
                      <span className="text-neutral-500">
                        {assignment.userEmail}
                      </span>
                    </>
                  ) : (
                    assignment.userId
                  )}
                </td>
                <td className="px-4 py-2">
                  {assignment.isActive ? 'Yes' : 'No'}
                </td>
                <td className="px-4 py-2">{createdDate(assignment)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
      {hidden > 0 ? (
        <p className="mt-2 text-sm text-neutral-500">
          And {hidden} more assignment{hidden === 1 ? '' : 's'}.
        </p>
      ) : null}
    </div>
  )
}
