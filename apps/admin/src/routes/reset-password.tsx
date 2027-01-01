import { createFileRoute } from '@tanstack/react-router'

import { ResetPasswordForm } from '@/components/reset-password-form'
import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute('/reset-password')({
  head: () => ({ meta: [pageTitle('Reset password')] }),
  validateSearch: (search: Record<string, unknown>): { token?: string } => ({
    token: typeof search.token === 'string' ? search.token : undefined,
  }),
  component: ResetPassword,
})

function ResetPassword() {
  const { token } = Route.useSearch()
  return <ResetPasswordForm token={token} />
}
