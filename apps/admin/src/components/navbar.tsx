import { Link } from '@tanstack/react-router'

import type { Session } from '../lib/auth'

type User = Session['user']

// Top navbar. The details/summary pair and the plain logout link need
// no JavaScript, so the menu works before hydration. No menu roles:
// native details gives no menu keyboard handling.
export function Navbar({ user }: { user: User }) {
  return (
    <header className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 border-b bg-white px-4 py-2">
      <span className="text-lg font-semibold">Admin</span>
      <nav className="flex gap-6">
        <Link
          to="/worksheets"
          className="text-sm font-medium text-neutral-600 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          Worksheets
        </Link>
        <Link
          to="/submissions"
          className="text-sm font-medium text-neutral-600 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          Submissions
        </Link>
      </nav>
      <details data-actions-menu className="relative justify-self-end">
        <summary
          role="button"
          className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-full bg-neutral-200 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {user.image ? (
            <img src={user.image} alt="" className="h-9 w-9 rounded-full" />
          ) : (
            user.name.charAt(0)
          )}
        </summary>
        <div className="absolute right-0 mt-2 w-56 rounded-md border bg-white p-2 shadow-lg">
          <div className="px-2 py-1 font-medium">{user.name}</div>
          <div className="px-2 py-1 text-sm text-neutral-500">{user.email}</div>
          <a
            href="/logout"
            className="mt-1 block rounded px-2 py-1 hover:bg-neutral-100"
          >
            Logout
          </a>
        </div>
      </details>
    </header>
  )
}
