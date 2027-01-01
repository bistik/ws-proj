import { Loader2Icon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Link } from '@tanstack/react-router'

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
import { loadTurnstile, TURNSTILE_SITE_KEY } from '@/lib/turnstile'

export function SignUpForm() {
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState(false)
  // Starts disabled so a click before hydration cannot submit the
  // form natively. The effect enables it once the page is live.
  const [pending, setPending] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [captchaToken, setCaptchaToken] = useState<string | null>(null)
  const widgetContainer = useRef<HTMLDivElement>(null)
  const widgetId = useRef<string | null>(null)

  const busy = pending || submitting || !captchaToken

  useEffect(() => {
    setPending(false)
  }, [])

  useEffect(() => {
    let active = true
    loadTurnstile()
      .then(() => {
        const container = widgetContainer.current
        const api = window.turnstile
        if (!active || !container || !api || widgetId.current) {
          return
        }
        widgetId.current = api.render(container, {
          sitekey: TURNSTILE_SITE_KEY,
          callback: (token) => setCaptchaToken(token),
          'expired-callback': () => setCaptchaToken(null),
          'error-callback': () => {
            setCaptchaToken(null)
            setError('Captcha check failed. Reload the page and try again.')
          },
        })
      })
      .catch(() => {
        if (active) {
          setError('Captcha could not load. Reload the page and try again.')
        }
      })
    return () => {
      active = false
      const id = widgetId.current
      widgetId.current = null
      if (id && window.turnstile) {
        window.turnstile.remove(id)
      }
    }
  }, [])

  async function signUp(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const name = String(formData.get('name'))
    const email = String(formData.get('email'))
    const password = String(formData.get('password'))

    setSubmitting(true)
    setError(null)
    try {
      const { error: authError } = await authClient.signUp.email(
        {
          name,
          email,
          password,
          callbackURL: `${window.location.origin}/verify-email`,
        },
        {
          headers: {
            'x-captcha-response': captchaToken ?? '',
          },
        },
      )
      if (authError) {
        setError(authError.message ?? 'Sign-up failed. Try again.')
        setCaptchaToken(null)
        if (widgetId.current && window.turnstile) {
          window.turnstile.reset(widgetId.current)
        }
        return
      }
      // A new account has role user and cannot open the admin app.
      // End the new session so the user can sign in after a role grant.
      try {
        await authClient.signOut()
      } catch (signOutError) {
        console.error('sign-out failed: the request threw', signOutError)
      }
      setCreated(true)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="bg-muted flex min-h-svh items-center justify-center p-8">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-2xl">Sign up</CardTitle>
          <CardDescription>
            Create an account for the admin panel.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6">
          {created ? (
            <p className="text-sm">
              Your account was created. Check your email for a verification
              link. An administrator must assign a role before you can sign in.
              Teacher or admin access needs a verified email address.
            </p>
          ) : (
            <form onSubmit={signUp} className="grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="name">Name</Label>
                <Input id="name" name="name" type="text" required />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="email">Email</Label>
                <Input id="email" name="email" type="email" required />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="password">Password</Label>
                <Input id="password" name="password" type="password" required />
              </div>
              <div ref={widgetContainer} />
              {error ? (
                <p className="text-destructive text-sm">{error}</p>
              ) : null}
              <Button type="submit" disabled={busy}>
                {submitting ? <Loader2Icon className="animate-spin" /> : null}
                Sign up
              </Button>
            </form>
          )}
          <p className="text-muted-foreground text-sm">
            Already have an account?{' '}
            <Link className="underline" to="/login">
              Sign in
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
