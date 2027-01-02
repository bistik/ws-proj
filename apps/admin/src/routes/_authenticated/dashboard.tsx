import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { pageTitle } from '@/lib/page-title'
import { acceptFollow } from '@/server/follows/accept-follow'
import { deleteFollow } from '@/server/follows/delete-follow'
import type { PendingFollow } from '@/server/follows/list-incoming-follows'
import { listIncomingFollows } from '@/server/follows/list-incoming-follows'
import { listOutgoingFollows } from '@/server/follows/list-outgoing-follows'
import type { Notification } from '@/server/notifications/list-notifications'
import { listNotifications } from '@/server/notifications/list-notifications'
import { markNotificationRead } from '@/server/notifications/mark-notification-read'
import { acceptTrackShare } from '@/server/tracks/accept-track-share'
import { cancelTrackShare } from '@/server/tracks/cancel-track-share'
import { declineTrackShare } from '@/server/tracks/decline-track-share'
import type { IncomingTrackShare } from '@/server/tracks/list-incoming-track-shares'
import { listIncomingTrackShares } from '@/server/tracks/list-incoming-track-shares'
import type { OutgoingTrackShare } from '@/server/tracks/list-outgoing-track-shares'
import { listOutgoingTrackShares } from '@/server/tracks/list-outgoing-track-shares'

type DashboardCard =
  | { key: string; kind: 'incoming-follow'; followId: string; message: string }
  | { key: string; kind: 'outgoing-follow'; followId: string; message: string }
  | {
      key: string
      kind: 'incoming-share'
      assignmentId: string
      message: string
    }
  | {
      key: string
      kind: 'outgoing-share'
      assignmentId: string
      trackId: string
      message: string
    }
  | { key: string; kind: 'notification'; message: string }

type DashboardData =
  | { status: 'ok'; cards: DashboardCard[]; unreadNotificationIds: string[] }
  | { status: 'error' }

const RESULT_NOTIFICATION_TYPES = new Set<Notification['type']>([
  'follow_request_accepted',
  'follow_request_declined',
  'track_share_request_accepted',
  'track_share_request_declined',
])

// Builds one card per pending request or result notification.
function buildCards(
  incomingFollows: PendingFollow[],
  outgoingFollows: PendingFollow[],
  notifications: Notification[],
  incomingShares: IncomingTrackShare[],
  outgoingShares: OutgoingTrackShare[],
): DashboardCard[] {
  const cards: DashboardCard[] = []
  const seen = new Set<string>()
  const shareActors = new Map<string, string>()
  for (const item of notifications) {
    if (item.type === 'track_share_request') {
      shareActors.set(item.entityId, item.actor.name)
    }
  }
  for (const follow of incomingFollows) {
    cards.push({
      key: `incoming-follow-${follow.id}`,
      kind: 'incoming-follow',
      followId: follow.id,
      message: `${follow.requester.name} sent you a follow request.`,
    })
  }
  for (const follow of outgoingFollows) {
    cards.push({
      key: `outgoing-follow-${follow.id}`,
      kind: 'outgoing-follow',
      followId: follow.id,
      message: `Follow request to ${follow.addressee.name} is pending.`,
    })
  }
  for (const share of incomingShares) {
    const actorName = shareActors.get(share.id)
    if (actorName === undefined) {
      continue
    }
    cards.push({
      key: `incoming-share-${share.id}`,
      kind: 'incoming-share',
      assignmentId: share.id,
      message: `${actorName} shared ${share.trackTitle} with you.`,
    })
  }
  for (const share of outgoingShares) {
    cards.push({
      key: `outgoing-share-${share.id}`,
      kind: 'outgoing-share',
      assignmentId: share.id,
      trackId: share.trackId,
      message: `You shared ${share.trackTitle} with ${share.userName}.`,
    })
  }
  for (const item of notifications) {
    if (!RESULT_NOTIFICATION_TYPES.has(item.type)) {
      continue
    }
    const key = `result-${item.type}-${item.entityId}`
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    const actorName = item.actor.name
    let message: string
    if (item.type === 'follow_request_accepted') {
      message = `${actorName} accepted your follow request.`
    } else if (item.type === 'follow_request_declined') {
      message = `${actorName} declined your follow request.`
    } else if (item.type === 'track_share_request_accepted') {
      message = `${actorName} accepted your track share request.`
    } else {
      message = `${actorName} declined your track share request.`
    }
    cards.push({ key, kind: 'notification', message })
  }
  return cards
}

export const Route = createFileRoute('/_authenticated/dashboard')({
  head: () => ({ meta: [pageTitle('Dashboard')] }),
  pendingComponent: () => (
    <div className="p-8" role="status">
      Loading dashboard...
    </div>
  ),
  loader: async (): Promise<DashboardData> => {
    const [incoming, outgoing, notifications, incomingShares, outgoingShares] =
      await Promise.all([
        listIncomingFollows(),
        listOutgoingFollows(),
        listNotifications(),
        listIncomingTrackShares(),
        listOutgoingTrackShares(),
      ])
    if (
      incoming.status !== 'ok' ||
      outgoing.status !== 'ok' ||
      notifications.status !== 'ok' ||
      incomingShares.status !== 'ok' ||
      outgoingShares.status !== 'ok'
    ) {
      return { status: 'error' }
    }
    return {
      status: 'ok',
      cards: buildCards(
        incoming.follows,
        outgoing.follows,
        notifications.notifications,
        incomingShares.shares,
        outgoingShares.shares,
      ),
      unreadNotificationIds: notifications.notifications
        .filter((item) => item.readAt === null)
        .map((item) => item.id),
    }
  },
  component: Dashboard,
})

type ActionOutcome =
  { status: 'ok' } | { status: 'error'; message?: string | null }

// The _authenticated layout supplies the session through the route context.
function Dashboard() {
  const { session } = Route.useRouteContext()
  const data = Route.useLoaderData()
  const router = useRouter()
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const markingIds = useRef(new Set<string>())

  useEffect(() => {
    if (data.status !== 'ok') return
    const ids = data.unreadNotificationIds.filter(
      (id) => !markingIds.current.has(id),
    )
    if (ids.length === 0) return
    for (const id of ids) {
      markingIds.current.add(id)
    }
    void Promise.all(
      ids.map(async (notificationId) => {
        try {
          const result = await markNotificationRead({
            data: { notificationId },
          })
          if (result.status === 'ok') return
          markingIds.current.delete(notificationId)
          console.error(`mark notification read failed: ${notificationId}`)
        } catch (error) {
          markingIds.current.delete(notificationId)
          console.error(
            'mark notification read failed: the request threw',
            error,
          )
        }
      }),
    )
  }, [data])

  async function runAction(
    key: string,
    action: () => Promise<ActionOutcome>,
    fallback: string,
  ) {
    if (busyKey !== null) return
    setBusyKey(key)
    try {
      const result = await action()
      if (result.status === 'ok') {
        await router.invalidate()
        return
      }
      toast.error(result.message ?? fallback)
    } catch (error) {
      console.error('dashboard action failed: the request threw', error)
      toast.error(fallback)
    } finally {
      setBusyKey(null)
    }
  }

  function actionButtons(card: DashboardCard) {
    if (card.kind === 'notification') {
      return null
    }
    const disabled = busyKey !== null
    if (card.kind === 'incoming-follow') {
      return (
        <>
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              void runAction(
                card.key,
                () => acceptFollow({ data: { followId: card.followId } }),
                'Could not accept follow. Try again.',
              )
            }
            className="cursor-pointer rounded border px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50"
          >
            Accept
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              void runAction(
                card.key,
                () => deleteFollow({ data: { followId: card.followId } }),
                'Could not decline follow. Try again.',
              )
            }
            className="cursor-pointer rounded border px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50"
          >
            Decline
          </button>
        </>
      )
    }
    if (card.kind === 'outgoing-follow') {
      return (
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            void runAction(
              card.key,
              () => deleteFollow({ data: { followId: card.followId } }),
              'Could not cancel follow request. Try again.',
            )
          }
          className="cursor-pointer rounded border px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50"
        >
          Cancel
        </button>
      )
    }
    if (card.kind === 'incoming-share') {
      return (
        <>
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              void runAction(
                card.key,
                () =>
                  acceptTrackShare({
                    data: { assignmentId: card.assignmentId },
                  }),
                'Could not accept track share. Try again.',
              )
            }
            className="cursor-pointer rounded border px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50"
          >
            Accept
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              void runAction(
                card.key,
                () =>
                  declineTrackShare({
                    data: { assignmentId: card.assignmentId },
                  }),
                'Could not decline track share. Try again.',
              )
            }
            className="cursor-pointer rounded border px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50"
          >
            Decline
          </button>
        </>
      )
    }
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() =>
          void runAction(
            card.key,
            () =>
              cancelTrackShare({
                data: {
                  trackId: card.trackId,
                  assignmentId: card.assignmentId,
                },
              }),
            'Could not cancel track share. Try again.',
          )
        }
        className="cursor-pointer rounded border px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50"
      >
        Cancel
      </button>
    )
  }

  return (
    <div className="p-8">
      <h1 className="text-4xl font-bold">Welcome back, {session.user.name}</h1>
      <section className="mt-8 max-w-2xl">
        <h2 className="mb-3 text-2xl font-bold">Notifications</h2>
        {data.status === 'error' ? (
          <p role="alert" className="text-destructive text-sm">
            Could not load notifications. Try again.
          </p>
        ) : data.cards.length === 0 ? (
          <p className="text-sm text-neutral-500">No notifications.</p>
        ) : (
          <ul className="grid gap-3">
            {data.cards.map((card) => (
              <li
                key={card.key}
                className="flex flex-wrap items-center justify-between gap-3 rounded border p-4"
              >
                <p className="text-sm">{card.message}</p>
                <div className="flex gap-2">{actionButtons(card)}</div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
