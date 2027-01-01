import { EyeIcon, EyeOffIcon, Loader2Icon } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Link, useNavigate, useSearch } from '@tanstack/react-router'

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
import { authClient, isAllowedRole } from '@/lib/auth'

export function LoginForm() {
  const { redirect, callback, reset } = useSearch({ from: '/login' })
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  // Starts disabled so a click before hydration cannot submit the
  // form natively. The effect enables it once the page is live.
  const [pending, setPending] = useState(true)
  // Which sign-in request is in flight. Drives the button spinners.
  const [submitting, setSubmitting] = useState<'email' | 'google' | null>(null)
  const [showPassword, setShowPassword] = useState(false)

  const target = redirect ?? '/dashboard'
  const busy = pending || submitting !== null

  // Signs out a signed-in user whose role cannot open the admin app.
  async function denyAccess() {
    try {
      await authClient.signOut()
    } catch (signOutError) {
      console.error('sign-out failed: the request threw', signOutError)
    }
    setError(
      'Your account role is not allowed to access the admin panel. Ask an administrator for access.',
    )
  }

  // Signs out a user who must verify the email before access.
  async function denyUnverified() {
    try {
      await authClient.signOut()
    } catch (signOutError) {
      console.error('sign-out failed: the request threw', signOutError)
    }
    setError('Email not verified. Verify your email before you sign in.')
  }

  // Checks the session only when the page opens from an OAuth callback.
  useEffect(() => {
    setPending(false)
    if (!callback) {
      return
    }
    let cancelled = false
    async function checkSession() {
      const { data } = await authClient.getSession()
      if (cancelled || !data) {
        return
      }
      if (!data.user.emailVerified) {
        await denyUnverified()
        return
      }
      if (isAllowedRole(data.user.role)) {
        navigate({ to: target })
        return
      }
      await denyAccess()
    }
    void checkSession()
    return () => {
      cancelled = true
    }
    // Runs once on mount. The target comes from the URL at that time.
  }, [])

  async function signIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const email = String(formData.get('email'))
    const password = String(formData.get('password'))

    setSubmitting('email')
    setError(null)
    try {
      const { error: authError } = await authClient.signIn.email({
        email,
        password,
      })
      if (authError) {
        setError(authError.message ?? 'Sign-in failed. Try again.')
        return
      }
      const { data } = await authClient.getSession()
      if (data?.user && !data.user.emailVerified) {
        await denyUnverified()
        return
      }
      if (!isAllowedRole(data?.user.role)) {
        await denyAccess()
        return
      }
      navigate({ to: target })
    } finally {
      setSubmitting(null)
    }
  }

  async function signInWithGoogle() {
    setSubmitting('google')
    setError(null)
    try {
      const params = new URLSearchParams({ callback: 'true' })
      if (redirect) {
        params.set('redirect', redirect)
      }
      const callbackURL = `/login?${params.toString()}`
      const { error: authError } = await authClient.signIn.social({
        provider: 'google',
        callbackURL,
      })
      if (authError) {
        setError(authError.message ?? 'Google sign-in failed. Try again.')
      }
    } finally {
      setSubmitting(null)
    }
  }

  return (
    <div className="bg-muted flex min-h-svh items-center justify-center p-8">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-2xl">Sign in</CardTitle>
          <CardDescription>
            Enter your email and password to open the admin panel.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6">
          {reset ? (
            <p className="text-sm" role="status">
              Your password was reset. Sign in with your new password.
            </p>
          ) : null}
          <form onSubmit={signIn} className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" name="email" type="email" required />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <Input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  className="pr-9"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="absolute top-0.5 right-0.5"
                  disabled={pending}
                  onClick={() => setShowPassword((visible) => !visible)}
                >
                  {showPassword ? (
                    <EyeOffIcon aria-hidden="true" />
                  ) : (
                    <EyeIcon aria-hidden="true" />
                  )}
                  <span className="sr-only">
                    {showPassword ? 'Hide password' : 'Show password'}
                  </span>
                </Button>
              </div>
            </div>
            <div className="text-right text-sm">
              <Link className="underline" to="/forgot-password">
                Forgot password?
              </Link>
            </div>
            {error ? <p className="text-destructive text-sm">{error}</p> : null}
            <Button type="submit" disabled={busy}>
              {submitting === 'email' ? (
                <Loader2Icon className="animate-spin" />
              ) : null}
              Sign in
            </Button>
          </form>
          <div className="grid gap-2">
            <div className="text-muted-foreground relative text-center text-xs uppercase">
              <span className="bg-card relative px-2">or</span>
            </div>
            <Button
              variant="outline"
              onClick={signInWithGoogle}
              disabled={busy}
            >
              {submitting === 'google' ? (
                <Loader2Icon className="animate-spin" />
              ) : null}
              Sign in with Google
            </Button>
          </div>
          <p className="text-muted-foreground text-sm">
            New here?{' '}
            <Link className="underline" to="/signup">
              Sign up
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
