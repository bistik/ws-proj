import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

// One notification with the actor summary from the API.
export type Notification = {
  id: string
  type:
    | 'follow_request'
    | 'track_share_request'
    | 'follow_request_accepted'
    | 'follow_request_declined'
    | 'track_share_request_accepted'
    | 'track_share_request_declined'
  entityId: string
  actorId: string
  actor: { id: string; name: string }
  readAt: string | null
  createdAt: string
}

export type ListNotificationsResult =
  | { status: 'ok'; notifications: Notification[] }
  | { status: 'error' }

// Server only. Lists the notifications of the signed-in user.
export const listNotifications = createServerFn({ method: 'GET' }).handler(
  async (): Promise<ListNotificationsResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(`${API_URL}/api/v1/notifications`, {
        headers: cookie ? { cookie } : {},
      })
    } catch (error) {
      console.error('list notifications failed: the API request threw', error)
      return { status: 'error' }
    }
    if (!res.ok) {
      console.error(
        `list notifications failed: the API answered ${res.status} ${res.statusText}`,
      )
      return { status: 'error' }
    }
    let body: { notifications: Notification[] }
    try {
      body = (await res.json()) as { notifications: Notification[] }
    } catch (error) {
      console.error('list notifications failed: not JSON', error)
      return { status: 'error' }
    }
    return { status: 'ok', notifications: body.notifications }
  },
)
