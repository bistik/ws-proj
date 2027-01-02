import { Link } from '@tanstack/react-router'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { isAdminRole } from '../lib/auth'
import type { Session } from '../lib/auth'

type User = Session['user']

// Top navbar. The user menu is a shadcn dropdown, so it needs the
// client bundles and opens only after hydration.
export function Navbar({ user }: { user: User }) {
  return (
    <header className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 border-b bg-white px-4 py-2">
      <Link to="/" className="text-lg font-semibold">
        Admin
      </Link>
      <nav className="flex gap-6">
        <Link
          to="/tracks"
          className="text-sm font-medium text-neutral-600 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          Tracks
        </Link>
        <Link
          to="/units"
          className="text-sm font-medium text-neutral-600 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          Units
        </Link>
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
        {isAdminRole(user.role) ? (
          <>
            <Link
              to="/llm-calls"
              className="text-sm font-medium text-neutral-600 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              LLM Calls
            </Link>
            <Link
              to="/users"
              className="text-sm font-medium text-neutral-600 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              Users
            </Link>
            <Link
              to="/badges"
              className="text-sm font-medium text-neutral-600 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              Badges
            </Link>
          </>
        ) : null}
      </nav>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger className="flex h-9 w-9 cursor-pointer items-center justify-center overflow-hidden rounded-full bg-neutral-200 text-sm font-medium justify-self-end focus-visible:outline-2 focus-visible:outline-offset-2">
          {user.image ? (
            <img src={user.image} alt="" className="h-9 w-9 rounded-full" />
          ) : (
            user.name.charAt(0)
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel>{user.name}</DropdownMenuLabel>
          <DropdownMenuLabel className="font-normal text-neutral-500">
            {user.email}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link to="/profile">Profile</Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href="/logout">Logout</a>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  )
}
