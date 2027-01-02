import {
  Link,
  createFileRoute,
  redirect,
  stripSearchParams,
  useNavigate,
  useHydrated,
  useRouter,
} from '@tanstack/react-router'
import type { SearchSchemaInput } from '@tanstack/react-router'
import type { FormEvent } from 'react'
import { useState } from 'react'
import { toast } from 'sonner'

import { authClient } from '@/lib/auth'
import { pageTitle } from '@/lib/page-title'
import type { UserOption } from '@/server/users/list-users'
import { listUsers } from '@/server/users/list-users'

// Rows per page on the Users page by default.
const DEFAULT_LIMIT = 20

type UserSearch = {
  search: string
  searchField: 'name' | 'email'
  page: number
  limit: number
}

// Parse one positive integer search value with a fallback.
function parsePositive(raw: unknown, fallback: number) {
  const value = typeof raw === 'number' ? raw : Number(raw)
  return Number.isInteger(value) && value >= 1 ? value : fallback
}

export const Route = createFileRoute('/_authenticated/users/')({
  head: () => ({ meta: [pageTitle('Users')] }),
  // The marker type makes the router use the optional input type for
  // links, so they stay clean without a search property.
  validateSearch: (
    search: SearchSchemaInput & {
      search?: unknown
      searchField?: unknown
      page?: unknown
      limit?: unknown
    },
  ): UserSearch => ({
    search: typeof search.search === 'string' ? search.search : '',
    searchField: search.searchField === 'email' ? 'email' : 'name',
    page: parsePositive(search.page, 1),
    limit: Math.min(parsePositive(search.limit, DEFAULT_LIMIT), 100),
  }),
  search: {
    middlewares: [
      stripSearchParams({
        search: '',
        searchField: 'name',
        page: 1,
        limit: DEFAULT_LIMIT,
      }),
    ],
  },
  loaderDeps: ({ search: { search, searchField, page, limit } }) => ({
    search,
    searchField,
    page,
    limit,
  }),
  loader: async ({ deps: { search, searchField, page, limit } }) => {
    const result = await listUsers({
      data: {
        page,
        limit,
        ...(search.trim() === '' ? {} : { search, searchField }),
      },
    })
    // Redirect a page beyond the last page to the last page.
    if (result && result.users.length === 0 && page > 1) {
      const lastPage = Math.max(1, Math.ceil(result.total / limit))
      if (page > lastPage) {
        throw redirect({
          to: '/users',
          search: { search, searchField, page: lastPage, limit },
        })
      }
    }
    return result
  },
  component: Users,
})

type Role = 'user' | 'teacher' | 'admin'

const ROLE_OPTIONS: Role[] = ['user', 'teacher', 'admin']

// One user table row. An admin can change a role on another user.
function UserRow({
  user,
  isSelf,
  hydrated,
}: {
  user: UserOption
  isSelf: boolean
  hydrated: boolean
}) {
  const router = useRouter()
  const [role, setRole] = useState<Role>(user.role as Role)
  const [selected, setSelected] = useState<Role>(user.role as Role)
  const [saving, setSaving] = useState(false)

  async function handleSave() {
    // Ignore a second save while the first request is in flight.
    if (saving) return
    setSaving(true)
    try {
      const { error } = await authClient.admin.setRole({
        userId: user.id,
        role: selected,
      })
      if (error) {
        console.error('change user role failed:', error)
        toast.error('Could not change role. Try again.')
        return
      }
      setRole(selected)
      toast.success('Role updated')
      await router.invalidate()
    } catch (error) {
      console.error('change user role failed: the request threw', error)
      toast.error('Could not change role. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <tr className="border-b">
      <td className="px-4 py-2">
        <Link
          to="/users/$userId"
          params={{ userId: user.id }}
          className="hover:underline"
        >
          {user.name}
        </Link>
      </td>
      <td className="px-4 py-2">{user.email}</td>
      <td className="px-4 py-2">{role}</td>
      <td className="px-4 py-2">
        {isSelf ? null : (
          <div className="flex items-center gap-2">
            <select
              aria-label={`Role for ${user.name}`}
              value={selected}
              disabled={!hydrated || saving}
              onChange={(event) => setSelected(event.target.value as Role)}
              className="rounded border px-2 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50"
            >
              {ROLE_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!hydrated || saving}
              onClick={() => void handleSave()}
              className="cursor-pointer rounded border px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        )}
      </td>
    </tr>
  )
}

function Users() {
  const data = Route.useLoaderData()
  const { session } = Route.useRouteContext()
  const { search, searchField, page, limit } = Route.useSearch()
  const navigate = useNavigate()
  const hydrated = useHydrated()

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const nextSearch = String(form.get('search') ?? '').trim()
    const nextField = form.get('searchField') === 'email' ? 'email' : 'name'
    void navigate({
      to: '/users',
      search: {
        search: nextSearch,
        searchField: nextSearch === '' ? 'name' : nextField,
        page: 1,
        limit,
      },
    })
  }

  if (data === null) {
    return (
      <div className="p-8">
        <h1 className="mb-4 text-4xl font-bold">Users</h1>
        <p role="alert" className="text-sm text-destructive">
          Could not load users. Try again.
        </p>
      </div>
    )
  }

  const users = data.users
  const totalPages = Math.max(1, Math.ceil(data.total / limit))

  return (
    <div className="p-8">
      <h1 className="mb-4 text-4xl font-bold">Users ({data.total})</h1>
      <form
        className="mb-4 flex flex-wrap items-end gap-2"
        onSubmit={handleSearch}
      >
        <label className="text-sm">
          <span className="block text-neutral-600">Search</span>
          <input
            name="search"
            type="search"
            defaultValue={search}
            className="rounded border px-2 py-1 text-sm"
          />
        </label>
        <label className="text-sm">
          <span className="block text-neutral-600">Field</span>
          <select
            name="searchField"
            defaultValue={searchField}
            className="rounded border px-2 py-1 text-sm"
          >
            <option value="name">Name</option>
            <option value="email">Email</option>
          </select>
        </label>
        <button
          type="submit"
          className="cursor-pointer rounded border px-3 py-1 text-sm"
        >
          Search
        </button>
      </form>
      <table className="w-full text-left text-sm">
        <thead>
          <tr>
            <th className="border-b px-4 py-2">Name</th>
            <th className="border-b px-4 py-2">Email</th>
            <th className="border-b px-4 py-2">Role</th>
            <th className="border-b px-4 py-2">Actions</th>
          </tr>
        </thead>
        <tbody>
          {users.length === 0 ? (
            <tr>
              <td className="px-4 py-2 text-neutral-500" colSpan={4}>
                No users found.
              </td>
            </tr>
          ) : (
            users.map((user) => (
              <UserRow
                key={user.id}
                user={user}
                isSelf={user.id === session.user.id}
                hydrated={hydrated}
              />
            ))
          )}
        </tbody>
      </table>
      {users.length === 0 ? null : (
        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            className="cursor-pointer rounded px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!hydrated || page <= 1}
            onClick={() =>
              navigate({
                to: '/users',
                search: {
                  search,
                  searchField,
                  page: page - 1,
                  limit,
                },
              })
            }
          >
            Previous
          </button>
          <span className="px-2 text-sm text-neutral-600">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            className="cursor-pointer rounded px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!hydrated || page >= totalPages}
            onClick={() =>
              navigate({
                to: '/users',
                search: {
                  search,
                  searchField,
                  page: page + 1,
                  limit,
                },
              })
            }
          >
            Next
          </button>
        </div>
      )}
    </div>
  )
}
