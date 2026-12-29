import { Link, createFileRoute, redirect } from '@tanstack/react-router'

import { getSession, isAllowedRole } from '../lib/auth'
import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute('/')({
  head: () => ({ meta: [pageTitle('Home')] }),
  beforeLoad: async () => {
    // Runs on the server during the first render, so a signed-in user
    // does not see the homepage before the redirect.
    const session = await getSession()
    if (session && isAllowedRole(session.user.role)) {
      throw redirect({ to: '/dashboard' })
    }
  },
  component: Home,
})

function Home() {
  return (
    <div className="p-8">
      <h1 className="text-4xl font-bold">Welcome to the worksheet project</h1>
      <p className="mt-4 text-lg">Sign in to manage your worksheets.</p>
      <div className="mt-6 flex gap-4">
        <Link className="text-lg underline" to="/login">
          Log in
        </Link>
        <Link className="text-lg underline" to="/signup">
          Sign up
        </Link>
      </div>
    </div>
  )
}
