import { Outlet, createFileRoute, redirect } from '@tanstack/react-router'

import { Navbar } from '../../components/navbar'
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
  component: AuthenticatedLayout,
})

// Shows the navbar above the content of every authenticated page.
function AuthenticatedLayout() {
  const { session } = Route.useRouteContext()

  return (
    <div>
      <Navbar user={session.user} />
      <Outlet />
    </div>
  )
}
