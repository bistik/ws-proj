import { createFileRoute } from '@tanstack/react-router'

import { SignInForm } from '@/components/sign-in-form'

// Accepts a relative path only: one leading slash, not two, and no
// backslash. Any other value is ignored. This blocks an open redirect.
function safeRedirect(value: unknown) {
  if (typeof value !== 'string') {
    return undefined
  }
  if (
    !value.startsWith('/') ||
    value.startsWith('//') ||
    value.includes('\\')
  ) {
    return undefined
  }
  return value
}

export const Route = createFileRoute('/login')({
  // Always write the key so an unsafe value cannot stay in the raw search.
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
    redirect: safeRedirect(search.redirect),
  }),
  component: Login,
})

function Login() {
  return <SignInForm />
}
