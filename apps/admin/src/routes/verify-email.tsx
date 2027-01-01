import { createFileRoute, Link } from '@tanstack/react-router'

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute('/verify-email')({
  head: () => ({ meta: [pageTitle('Verify email')] }),
  validateSearch: (search: Record<string, unknown>): { error?: string } => ({
    error: typeof search.error === 'string' ? search.error : undefined,
  }),
  component: VerifyEmail,
})

function VerifyEmail() {
  const { error } = Route.useSearch()

  return (
    <div className="bg-muted flex min-h-svh items-center justify-center p-8">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-2xl">
            {error ? 'Verification failed' : 'Email verified'}
          </CardTitle>
          <CardDescription>
            {error
              ? 'This verification link is invalid or expired.'
              : 'Your email address is verified.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <p className="text-sm">
            {error
              ? 'The link could not verify your email address. Sign up again or sign in after an administrator assigns your role.'
              : 'You can now sign in to the admin panel.'}
          </p>
          <Link className="text-sm underline" to="/login">
            Sign in
          </Link>
        </CardContent>
      </Card>
    </div>
  )
}
