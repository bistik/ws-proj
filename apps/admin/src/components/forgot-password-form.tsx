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

export function ForgotPasswordForm() {
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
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

  function resetCaptcha() {
    setCaptchaToken(null)
    if (widgetId.current && window.turnstile) {
      window.turnstile.reset(widgetId.current)
    }
  }

  async function requestReset(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const email = String(formData.get('email'))

    setSubmitting(true)
    setError(null)
    try {
      const { error: authError } = await authClient.requestPasswordReset(
        {
          email,
          redirectTo: `${window.location.origin}/reset-password`,
        },
        {
          headers: {
            'x-captcha-response': captchaToken ?? '',
          },
        },
      )
      if (authError) {
        setError(
          authError.message ?? 'Could not send the reset email. Try again.',
        )
        resetCaptcha()
        return
      }
      setSent(true)
    } catch (requestError) {
      console.error('password reset request failed:', requestError)
      setError('Could not send the reset email. Try again later.')
      resetCaptcha()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="bg-muted flex min-h-svh items-center justify-center p-8">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-2xl">Forgot password</CardTitle>
          <CardDescription>
            Enter your email to get a password reset link.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6">
          {sent ? (
            <p className="text-sm">
              If an account exists for that email, we sent a reset link. Check
              your inbox.
            </p>
          ) : (
            <form onSubmit={requestReset} className="grid gap-4">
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
              <div ref={widgetContainer} />
              {error ? (
                <p className="text-destructive text-sm">{error}</p>
              ) : null}
              <Button type="submit" disabled={busy}>
                {submitting ? <Loader2Icon className="animate-spin" /> : null}
                Send reset link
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
