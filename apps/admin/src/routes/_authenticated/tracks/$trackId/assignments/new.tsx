import { useForm } from '@tanstack/react-form'
import { useEffect, useRef, useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'

import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { StatusPage } from '@/components/ui/status-page'
import { createTrackAssignment } from '@/server/tracks/create-track-assignment'
import { getTrack } from '@/server/tracks/get-track'
import { listUsers } from '@/server/users/list-users'
import { pageTitle } from '@/lib/page-title'

export const Route = createFileRoute(
  '/_authenticated/tracks/$trackId/assignments/new',
)({
  head: () => ({ meta: [pageTitle('Tracks')] }),
  loader: async ({ params }) => {
    const track = await getTrack({ data: { trackId: params.trackId } })
    // Unknown, soft-deleted, or foreign tracks show the not-found state.
    if (track.status !== 'ok') {
      return { track, users: null }
    }
    const users = await listUsers({ data: { page: 1, limit: 100 } })
    return { track, users }
  },
  component: NewTrackAssignment,
})

// The user field is required.
const userSchema = z.string().min(1, 'Select a user.')

type UserOption = {
  id: string
  name: string
  email: string
}

function NewTrackAssignment() {
  const { track, users } = Route.useLoaderData()
  const { trackId } = Route.useParams()
  const navigate = useNavigate()
  const [options, setOptions] = useState<UserOption[]>(users?.users ?? [])
  const [query, setQuery] = useState('')
  const [selectedUser, setSelectedUser] = useState<UserOption | null>(null)
  const [hasSearched, setHasSearched] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const hasSearchedRef = useRef(false)
  const generation = useRef(0)

  const trimmedQuery = query.trim()
  const showShortHint = trimmedQuery.length < 2
  const displayedUsers =
    selectedUser !== null &&
    !options.some((user) => user.id === selectedUser.id)
      ? [...options, selectedUser]
      : options

  useEffect(() => {
    generation.current += 1
    const requestId = generation.current
    const search = query.trim()

    if (search.length < 2) {
      const restoreInitial = hasSearchedRef.current
      hasSearchedRef.current = false
      setHasSearched(false)
      setSearchError(null)
      if (!restoreInitial) {
        return
      }
      void (async () => {
        const result = await listUsers({ data: { page: 1, limit: 100 } })
        if (requestId !== generation.current) {
          return
        }
        if (result === null) {
          setSearchError('Could not load users. Try again.')
          return
        }
        setOptions(result.users)
      })()
      return
    }

    setSearchError(null)
    const searchField = search.includes('@') ? 'email' : 'name'
    const timer = setTimeout(() => {
      void (async () => {
        const result = await listUsers({
          data: { page: 1, limit: 100, search, searchField },
        })
        if (requestId !== generation.current) {
          return
        }
        if (result === null) {
          setSearchError('Could not load users. Try again.')
          return
        }
        setOptions(result.users)
        hasSearchedRef.current = true
        setHasSearched(true)
      })()
    }, 500)
    return () => clearTimeout(timer)
  }, [query])

  function clearSearch() {
    generation.current += 1
    setQuery('')
  }

  const form = useForm({
    defaultValues: { userId: '' },
    onSubmit: async ({ value }) => {
      try {
        const assignment = await createTrackAssignment({
          data: { trackId, userId: value.userId },
        })
        if (!assignment) {
          toast.error(
            'Assign user failed. The user may already have this track.',
          )
          return
        }
        toast.success('User assigned to this track')
        // Waits for the assignments loader, so isSubmitting stays on
        // until the assignments page is live.
        await navigate({
          to: '/tracks/$trackId/assignments',
          params: { trackId },
        })
      } catch (error) {
        console.error('create track assignment failed: request threw', error)
        toast.error('Assign user failed. The user may already have this track.')
      }
    },
  })

  if (track.status === 'not-found') {
    return (
      <StatusPage
        title="Track not found"
        description="The track does not exist, was deleted, or belongs to another user."
        status="not-found"
      />
    )
  }

  if (track.status === 'error') {
    return (
      <StatusPage
        title="Track"
        description="Could not load the track. Try again."
        status="error"
      />
    )
  }

  if (users == null) {
    return (
      <StatusPage
        title={track.track.title}
        description="Could not load the users. Try again."
        status="error"
      />
    )
  }

  return (
    <div className="p-8">
      <nav aria-label="Breadcrumb" className="mb-4 text-sm text-neutral-500">
        <Link to="/tracks" className="hover:underline">
          Tracks
        </Link>
        <span className="mx-1.5">/</span>
        <Link
          to="/tracks/$trackId/assignments"
          params={{ trackId }}
          className="hover:underline"
        >
          Assignments
        </Link>
        <span className="mx-1.5">/</span>
        <span>Add assignment</span>
      </nav>
      <h1 className="mb-4 text-4xl font-bold">Add assignment</h1>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          // A second submit in the same tick would start a concurrent
          // handleSubmit. TanStack Form does not support that, so block.
          if (form.state.isSubmitting) {
            return
          }
          void form.handleSubmit()
        }}
        className="grid max-w-md gap-4"
      >
        <form.Field
          name="userId"
          validators={{
            onChange: userSchema,
          }}
        >
          {(field) => {
            const issue = field.state.meta.errors.at(0)
            function selectUser(value: string) {
              field.handleChange(value)
              if (value === '') {
                setSelectedUser(null)
                return
              }
              const selected = displayedUsers.find((user) => user.id === value)
              if (selected !== undefined) {
                setSelectedUser(selected)
              }
            }
            return (
              <div className="grid gap-2">
                <Label htmlFor="userId">User</Label>
                <div className="grid gap-2">
                  <Label htmlFor="user-search">Search users</Label>
                  <div className="flex gap-2">
                    <Input
                      id="user-search"
                      placeholder="Search by name or email"
                      value={query}
                      onChange={(event) => {
                        generation.current += 1
                        setQuery(event.target.value)
                      }}
                    />
                    {query.length > 0 ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={clearSearch}
                      >
                        Clear
                      </Button>
                    ) : null}
                  </div>
                  {showShortHint ? (
                    <p className="text-muted-foreground text-sm">
                      Type at least 2 characters to search.
                    </p>
                  ) : null}
                  {searchError ? (
                    <p className="text-destructive text-sm" role="alert">
                      {searchError}
                    </p>
                  ) : null}
                </div>
                <select
                  id="userId"
                  name="userId"
                  className="border-input bg-background h-9 rounded-md border px-3 text-sm"
                  value={field.state.value}
                  onBlur={(event) => {
                    // A change before hydration never reaches the form
                    // state. The blur syncs the select value as a catch.
                    selectUser(event.target.value)
                    field.handleBlur()
                  }}
                  onChange={(event) => selectUser(event.target.value)}
                >
                  <option value="">Select a user</option>
                  {displayedUsers.map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.name} ({user.email})
                    </option>
                  ))}
                </select>
                {hasSearched && options.length === 0 ? (
                  <p className="text-muted-foreground text-sm">
                    No users match the search.
                  </p>
                ) : null}
                {issue ? (
                  <p className="text-destructive text-sm">{issue.message}</p>
                ) : null}
              </div>
            )
          }}
        </form.Field>
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? (
                <Loader2Icon
                  className="animate-spin"
                  data-testid="create-track-assignment-spinner"
                />
              ) : null}
              Assign user
            </Button>
          )}
        </form.Subscribe>
      </form>
    </div>
  )
}
