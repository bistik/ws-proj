import { createFileRoute, redirect } from '@tanstack/react-router'

import { signOut } from '../lib/auth'
import { pageTitle } from '@/lib/page-title'

// The navbar logout link points here as a plain href. The browser
// does a full navigation, so the link works before hydration too.
export const Route = createFileRoute('/logout')({
  head: () => ({ meta: [pageTitle('Login')] }),
  beforeLoad: async () => {
    await signOut()
    // /login declares validateSearch, so the router types require
    // the search property. undefined keeps the URL free of a query.
    throw redirect({ to: '/login', search: { redirect: undefined } })
  },
})
