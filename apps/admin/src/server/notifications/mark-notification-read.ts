import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

export type MarkNotificationReadResult =
  | { status: 'ok' }
  | { status: 'error' }

// Server only. Marks one notification of the signed-in user read.
export const markNotificationRead = createServerFn({ method: 'POST' })
  .validator((input: { notificationId: string }) => input)
  .handler(async ({ data }): Promise<MarkNotificationReadResult> => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/notifications/${encodeURIComponent(data.notificationId)}`,
        {
          method: 'PATCH',
          headers: {
            'content-type': 'application/json',
            ...(cookie ? { cookie } : {}),
          },
          body: JSON.stringify({ read: true }),
        },
      )
    } catch (error) {
      console.error(
        'mark notification read failed: the API request threw',
        error,
      )
      return { status: 'error' }
    }
    if (!res.ok) {
      console.error(
        `mark notification read failed: the API answered ${res.status} ${res.statusText}`,
      )
      return { status: 'error' }
    }
    return { status: 'ok' }
  })
