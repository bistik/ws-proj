import { HeadContent, Scripts, createRootRoute } from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import { TanStackDevtools } from '@tanstack/react-devtools'
import { Toaster } from 'sonner'

import appCss from '../styles.css?url'

// Early close behavior for the details menus with data-actions-menu.
// The inline script runs before the JS bundles, so a click outside or
// a new open row closes a menu even before React hydrates.
const actionsMenuScript = `
  var MENU_SELECTOR = 'details[data-actions-menu]'
  document.addEventListener(
    'toggle',
    function (event) {
      var details = event.target
      if (!(details instanceof HTMLDetailsElement)) return
      if (!details.matches(MENU_SELECTOR) || !details.open) return
      document.querySelectorAll(MENU_SELECTOR).forEach(function (menu) {
        if (menu !== details && menu.open) menu.open = false
      })
    },
    true,
  )
  document.addEventListener('pointerdown', function (event) {
    if (!(event.target instanceof Node)) return
    document.querySelectorAll(MENU_SELECTOR).forEach(function (menu) {
      if (menu.open && !menu.contains(event.target)) menu.open = false
    })
  })
`

export const Route = createRootRoute({
  head: () => ({
    meta: [
      {
        charSet: 'utf-8',
      },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1',
      },
      {
        title: 'TanStack Start Starter',
      },
    ],
    links: [
      {
        rel: 'stylesheet',
        href: appCss,
      },
    ],
    scripts: [
      {
        children: actionsMenuScript,
      },
    ],
  }),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Toaster position="top-center" offset={{ top: 64 }} />
        {/* Bottom-left, away from the top-center toaster. */}
        <TanStackDevtools
          config={{
            position: 'bottom-left',
          }}
          plugins={[
            {
              name: 'Tanstack Router',
              render: <TanStackRouterDevtoolsPanel />,
            },
          ]}
        />
        <Scripts />
      </body>
    </html>
  )
}
