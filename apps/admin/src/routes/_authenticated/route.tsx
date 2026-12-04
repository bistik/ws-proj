import { createFileRoute, redirect } from '@tanstack/react-router'

import { getSession } from '../../lib/auth'

// Layout for every route that needs a signed-in user. The pathless
// directory keeps the URL flat: /dashboard, not /_authenticated/dashboard.
export const Route = createFileRoute('/_authenticated')({
  beforeLoad: async ({ location }) => {
    const session = await getSession()
    if (!session) {
      throw redirect({
        to: '/login',
        search: { redirect: location.pathname },
      })
    }
    return { session }
  },
})
