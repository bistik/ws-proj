import { createFileRoute } from '@tanstack/react-router'

import { SignUpForm } from '@/components/sign-up-form'
import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute('/signup')({
  head: () => ({ meta: [pageTitle('Sign up')] }),
  component: SignUp,
})

function SignUp() {
  return <SignUpForm />
}
