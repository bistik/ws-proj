import { createFileRoute } from '@tanstack/react-router'

import { LoginForm } from '@/components/login-form'
import { pageTitle } from '@/lib/page-title'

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

// Marks a return from the Google OAuth callback.
function isCallback(value: unknown) {
  return value === true || value === 1 || value === '1' || value === 'true'
}

export const Route = createFileRoute('/login')({
  head: () => ({ meta: [pageTitle('Login')] }),
  // Always write the key so an unsafe value cannot stay in the raw search.
  validateSearch: (
    search: Record<string, unknown>,
  ): { redirect?: string; callback?: boolean; reset?: boolean } => ({
    redirect: safeRedirect(search.redirect),
    callback: isCallback(search.callback) ? true : undefined,
    reset: isCallback(search.reset) ? true : undefined,
  }),
  component: Login,
})

function Login() {
  return <LoginForm />
}
