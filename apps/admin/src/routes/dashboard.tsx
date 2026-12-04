import { createFileRoute, redirect } from '@tanstack/react-router'

import { getSession } from '../lib/auth'

export const Route = createFileRoute('/dashboard')({
  beforeLoad: async () => {
    const session = await getSession()
    if (!session) {
      throw redirect({ to: '/login' })
    }
    return { session }
  },
  component: Dashboard,
})

function Dashboard() {
  const { session } = Route.useRouteContext()

  return (
    <div className="p-8">
      <h1 className="text-4xl font-bold">Welcome back, {session.user.name}</h1>
    </div>
  )
}
