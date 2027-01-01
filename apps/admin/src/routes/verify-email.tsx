import { useEffect, useState } from 'react'

import { createFileRoute, Link } from '@tanstack/react-router'

import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { authClient } from '@/lib/auth'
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
  const [pending, setPending] = useState(true)
  const [sending, setSending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    setPending(false)
  }, [])

  async function resend(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const email = String(formData.get('email'))
    setSending(true)
    setMessage(null)
    try {
      const { error: authError } = await authClient.sendVerificationEmail({
        email,
        callbackURL: `${window.location.origin}/verify-email`,
      })
      setMessage(
        authError
          ? (authError.message ?? 'Could not send the verification email.')
          : 'If the account is unverified, a new verification email was sent. Check your inbox.',
      )
    } catch (resendError) {
      console.error('resend failed: the request threw', resendError)
      setMessage('Could not send the verification email. Try again later.')
    } finally {
      setSending(false)
    }
  }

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
          {error ? (
            <>
              <p className="text-sm">
                Request a new verification email below, or sign in after an
                administrator assigns your role.
              </p>
              <form onSubmit={resend} className="grid gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                  />
                </div>
                {message ? <p className="text-sm">{message}</p> : null}
                <Button type="submit" disabled={pending || sending}>
                  {sending ? 'Sending...' : 'Resend verification email'}
                </Button>
              </form>
            </>
          ) : (
            <p className="text-sm">You can now sign in to the admin panel.</p>
          )}
          <Link className="text-sm underline" to="/login">
            Sign in
          </Link>
        </CardContent>
      </Card>
    </div>
  )
}
