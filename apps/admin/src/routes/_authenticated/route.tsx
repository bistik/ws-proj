import { Outlet, createFileRoute, redirect } from '@tanstack/react-router'

import { Navbar } from '../../components/navbar'
import { getSession, isAdminRole, isAllowedRole } from '../../lib/auth'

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
    if (!isAllowedRole(session.user.role)) {
      throw redirect({ to: '/login', search: { redirect: undefined } })
    }
    if (!session.user.emailVerified) {
      throw redirect({ to: '/login', search: { redirect: undefined } })
    }
    const path = location.pathname.toLowerCase()
    const adminOnly = ['/badges', '/llm-calls', '/users']
    if (
      adminOnly.some(
        (prefix) => path === prefix || path.startsWith(`${prefix}/`),
      ) &&
      !isAdminRole(session.user.role)
    ) {
      throw redirect({ to: '/dashboard' })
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
