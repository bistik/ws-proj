import { createFileRoute } from '@tanstack/react-router'

import { ForgotPasswordForm } from '@/components/forgot-password-form'
import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute('/forgot-password')({
  head: () => ({ meta: [pageTitle('Forgot password')] }),
  component: ForgotPassword,
})

function ForgotPassword() {
  return <ForgotPasswordForm />
}
