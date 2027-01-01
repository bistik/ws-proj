import { Loader2Icon } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Link, useNavigate } from '@tanstack/react-router'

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

type ResetPasswordFormProps = {
  token?: string
  error?: string
}

export function ResetPasswordForm({
  token,
  error: linkError,
}: ResetPasswordFormProps) {
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  // Starts disabled so a click before hydration cannot submit the
  // form natively. The effect enables it once the page is live.
  const [pending, setPending] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    setPending(false)
  }, [])

  async function resetPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const newPassword = String(formData.get('newPassword'))
    const confirmPassword = String(formData.get('confirmPassword'))

    setError(null)
    if (newPassword !== confirmPassword) {
      setError('The passwords do not match.')
      return
    }
    if (!token) {
      setError('This reset link is invalid or expired.')
      return
    }

    setSubmitting(true)
    try {
      const { error: authError } = await authClient.resetPassword({
        token,
        newPassword,
      })
      if (authError) {
        setError(
          authError.message ??
            'Could not reset the password. The link may be invalid or expired.',
        )
        return
      }
      navigate({ to: '/login', search: { reset: true } })
    } catch (resetError) {
      console.error('password reset failed:', resetError)
      setError(
        'Could not reset the password. The link may be invalid or expired.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="bg-muted flex min-h-svh items-center justify-center p-8">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-2xl">
            {linkError ? 'Reset link invalid' : 'Reset password'}
          </CardTitle>
          <CardDescription>
            {linkError
              ? 'This reset link is invalid or expired.'
              : 'Enter a new password for your account.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6">
          {linkError ? (
            <>
              <p className="text-sm">Request a new reset link below.</p>
              <Link className="text-sm underline" to="/forgot-password">
                Request a new reset link
              </Link>
            </>
          ) : (
            <form onSubmit={resetPassword} className="grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="new-password">New password</Label>
                <Input
                  id="new-password"
                  name="newPassword"
                  type="password"
                  autoComplete="new-password"
                  required
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="confirm-password">Confirm password</Label>
                <Input
                  id="confirm-password"
                  name="confirmPassword"
                  type="password"
                  autoComplete="new-password"
                  required
                />
              </div>
              {error ? (
                <p className="text-destructive text-sm">{error}</p>
              ) : null}
              <Button type="submit" disabled={pending || submitting}>
                {submitting ? <Loader2Icon className="animate-spin" /> : null}
                Reset password
              </Button>
            </form>
          )}
          <Link className="text-sm underline" to="/login">
            Back to sign in
          </Link>
        </CardContent>
      </Card>
    </div>
  )
}
