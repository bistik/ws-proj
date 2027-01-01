import { Link, createFileRoute } from '@tanstack/react-router'

import { StatusPage } from '@/components/ui/status-page'
import { pageTitle } from '@/lib/page-title'
import { getUserDetail } from '@/server/users/get-user-detail'
import { listUserFollows } from '@/server/users/list-user-follows'
import { listUserTracks } from '@/server/users/list-user-tracks'

export const Route = createFileRoute('/_authenticated/users/$userId/')({
  head: () => ({ meta: [pageTitle('User')] }),
  pendingComponent: () => (
    <div className="p-8" role="status">
      Loading user...
    </div>
  ),
  loader: async ({ params }) => {
    const user = await getUserDetail({ data: { userId: params.userId } })
    if (user.status !== 'ok') {
      return { user, follows: null, tracks: null }
    }
    const [follows, tracks] = await Promise.all([
      listUserFollows({ data: { userId: params.userId } }),
      listUserTracks({ data: { userId: params.userId } }),
    ])
    return { user, follows, tracks }
  },
  component: UserDetailPage,
})

function UserDetailPage() {
  const { user, follows, tracks } = Route.useLoaderData()

  if (user.status === 'not-found') {
    return (
      <StatusPage
        title="User not found"
        description="The user does not exist."
        status="not-found"
      />
    )
  }

  if (user.status === 'error') {
    return (
      <StatusPage
        title="User"
        description="Could not load the user. Try again."
        status="error"
      />
    )
  }

  const peers = follows?.status === 'ok' ? follows.follows : null

  return (
    <div className="p-8">
      <h1 className="mb-4 text-4xl font-bold">{user.user.name}</h1>
      <dl className="mb-6 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-neutral-600">Email</dt>
        <dd>{user.user.email}</dd>
        <dt className="text-neutral-600">Role</dt>
        <dd>{user.user.role}</dd>
      </dl>

      <FollowSection title="Followers" peers={peers} empty="No followers." />
      <FollowSection title="Following" peers={peers} empty="No following." />

      <section className="mt-6">
        <h2 className="mb-2 text-2xl font-bold">Tracks</h2>
        {tracks === null ? (
          <p role="alert" className="text-sm text-destructive">
            Could not load tracks. Try again.
          </p>
        ) : tracks.status !== 'ok' ? (
          <p role="alert" className="text-sm text-destructive">
            Could not load tracks. Try again.
          </p>
        ) : tracks.assignments.length === 0 ? (
          <p className="text-sm text-neutral-500">No tracks.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                <th className="border-b px-4 py-2">Title</th>
                <th className="border-b px-4 py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {tracks.assignments.map((assignment) => (
                <tr
                  key={assignment.id}
                  className={
                    assignment.isActive
                      ? 'border-b bg-neutral-100 font-medium'
                      : 'border-b'
                  }
                >
                  <td className="px-4 py-2">{assignment.trackTitle}</td>
                  <td className="px-4 py-2">
                    {assignment.isActive ? 'Current' : 'Not current'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}

// Renders one follow section. Both sections show the accepted peers.
function FollowSection({
  title,
  peers,
  empty,
}: {
  title: string
  peers: { id: string; name: string }[] | null
  empty: string
}) {
  return (
    <section className="mt-6">
      <h2 className="mb-2 text-2xl font-bold">{title}</h2>
      {peers === null ? (
        <p role="alert" className="text-sm text-destructive">
          Could not load {title.toLowerCase()}. Try again.
        </p>
      ) : peers.length === 0 ? (
        <p className="text-sm text-neutral-500">{empty}</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {peers.map((peer) => (
            <li key={peer.id}>
              <Link
                to="/users/$userId"
                params={{ userId: peer.id }}
                className="hover:underline"
              >
                {peer.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
