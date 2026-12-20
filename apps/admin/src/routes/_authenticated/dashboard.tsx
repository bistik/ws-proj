import { createFileRoute } from '@tanstack/react-router'

import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute('/_authenticated/dashboard')({
  head: () => ({ meta: [pageTitle('Dashboard')] }),
  component: Dashboard,
})

// The _authenticated layout supplies the session through the route context.
function Dashboard() {
  const { session } = Route.useRouteContext()

  return (
    <div className="p-8">
      <h1 className="text-4xl font-bold">Welcome back, {session.user.name}</h1>
    </div>
  )
}
