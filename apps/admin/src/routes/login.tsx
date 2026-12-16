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
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => {
    const redirect = safeRedirect(search.redirect)
    return redirect === undefined ? {} : { redirect }
  },
  component: Login,
})

function Login() {
  return <SignInForm />
}
