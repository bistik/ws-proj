import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/signup')({
  component: SignUp,
})

// Placeholder. The real sign-up flow is a separate issue.
function SignUp() {
  return (
    <div className="p-8">
      <h1 className="text-4xl font-bold">Sign up</h1>
      <p className="mt-4 text-lg">Sign-up is not available yet</p>
    </div>
  )
}
