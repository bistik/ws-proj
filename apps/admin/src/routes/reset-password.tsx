import { createFileRoute } from '@tanstack/react-router'

import { ResetPasswordForm } from '@/components/reset-password-form'
import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute('/reset-password')({
  head: () => ({ meta: [pageTitle('Reset password')] }),
  validateSearch: (
    search: Record<string, unknown>,
  ): { token?: string; error?: string } => ({
    token: typeof search.token === 'string' ? search.token : undefined,
    error: typeof search.error === 'string' ? search.error : undefined,
  }),
  component: ResetPassword,
})

function ResetPassword() {
  const { token, error } = Route.useSearch()
  return <ResetPasswordForm token={token} error={error} />
}
