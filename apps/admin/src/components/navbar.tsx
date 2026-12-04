import type { Session } from '../lib/auth'

type User = Session['user']

// Top navbar. The avatar opens the user menu. The details/summary
// pair and the plain logout link need no JavaScript. The menu stays
// usable before React hydration attaches the click handlers.
// The menu has no menu/menuitem roles. Native details gives no menu
// keyboard handling, so those roles would promise too much.
export function Navbar({ user }: { user: User }) {
  return (
    <header className="flex items-center justify-between border-b bg-white px-4 py-2">
      <span className="text-lg font-semibold">Admin</span>
      <details className="relative">
        <summary
          role="button"
          className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-full bg-neutral-200 text-sm font-medium"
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
