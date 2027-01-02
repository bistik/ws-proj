import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'

import { pageTitle } from '@/lib/page-title'
import type { AcceptedFollow } from '@/server/follows/list-accepted-follows'
import { listAcceptedFollows } from '@/server/follows/list-accepted-follows'
import { deleteFollow } from '@/server/follows/delete-follow'

export const Route = createFileRoute('/_authenticated/profile')({
  head: () => ({ meta: [pageTitle('Profile')] }),
  pendingComponent: () => (
    <div className="p-8" role="status">
      Loading profile...
    </div>
  ),
  loader: () => listAcceptedFollows(),
  component: Profile,
})

type Peer = {
  followId: string
  id: string
  name: string
}

// Picks the other participant of an accepted follow.
function peerOf(follow: AcceptedFollow, userId: string): Peer {
  const peer =
    follow.requester.id === userId ? follow.addressee : follow.requester
  return { followId: follow.id, id: peer.id, name: peer.name }
}

function Profile() {
  const data = Route.useLoaderData()
  const { session } = Route.useRouteContext()
  const router = useRouter()
  const [unfollowingId, setUnfollowingId] = useState<string | null>(null)

  async function handleUnfollow(followId: string) {
    if (unfollowingId !== null) return
    setUnfollowingId(followId)
    try {
      const result = await deleteFollow({ data: { followId } })
      if (result.status === 'ok') {
        toast.success('Unfollowed')
        // The loader owns both lists, so a refetch refreshes both.
        await router.invalidate()
        return
      }
      toast.error(result.message ?? 'Could not unfollow. Try again.')
    } catch (error) {
      console.error('delete follow failed: the request threw', error)
      toast.error('Could not unfollow. Try again.')
    } finally {
      setUnfollowingId(null)
    }
  }

  const peers =
    data.status === 'ok'
      ? data.follows.map((follow) => peerOf(follow, session.user.id))
      : null

  return (
    <div className="p-8">
      <h1 className="mb-2 text-4xl font-bold">{session.user.name}</h1>
      <p className="mb-4 text-sm text-neutral-600">{session.user.email}</p>
      <FollowSection
        title="Followers"
        peers={peers}
        empty="No followers."
        unfollowing={unfollowingId !== null}
        onUnfollow={handleUnfollow}
      />
      <FollowSection
        title="Following"
        peers={peers}
        empty="No following."
        unfollowing={unfollowingId !== null}
        onUnfollow={handleUnfollow}
      />
    </div>
  )
}

// Renders one follow section. Both sections show the accepted peers.
function FollowSection({
  title,
  peers,
  empty,
  unfollowing,
  onUnfollow,
}: {
  title: string
  peers: Peer[] | null
  empty: string
  unfollowing: boolean
  onUnfollow: (followId: string) => Promise<void>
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
            <li key={peer.followId} className="flex items-center gap-3">
              <span>{peer.name}</span>
              <button
                type="button"
                disabled={unfollowing}
                onClick={() => void onUnfollow(peer.followId)}
                className="cursor-pointer rounded border px-2 py-1 text-xs disabled:cursor-not-allowed disabled:opacity-50"
              >
                Unfollow
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
