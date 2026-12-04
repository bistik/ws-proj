import { createFileRoute, redirect } from '@tanstack/react-router'

import { signOut } from '../lib/auth'

// The navbar logout link points here as a plain href. The browser
// does a full navigation, so the link works before hydration too.
export const Route = createFileRoute('/logout')({
  beforeLoad: async () => {
    await signOut()
    throw redirect({ to: '/login' })
  },
})
