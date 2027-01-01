import type { Page } from '@playwright/test'

// Replaces the Turnstile script with a fake widget that records render
// and reset calls on window.__turnstileTest.
export async function installFakeTurnstile(page: Page) {
  await page.addInitScript(() => {
    type FakeOptions = { callback?: (token: string) => void }
    type FakeContainer = HTMLElement & { __turnstileOptions?: FakeOptions }

    const state = { renders: 0, resets: 0, tokens: 0 }
    const host = window as unknown as Window & {
      __turnstileTest: typeof state
      turnstile: unknown
      [key: string]: unknown
    }
    host.__turnstileTest = state

    function createInput(container: FakeContainer): HTMLInputElement {
      const existing = container.querySelector<HTMLInputElement>(
        'input[name="cf-turnstile-response"]',
      )
      if (existing) {
        return existing
      }
      const input = document.createElement('input')
      input.type = 'hidden'
      input.name = 'cf-turnstile-response'
      container.appendChild(input)
      return input
    }

    function render(
      container: FakeContainer | string,
      options: FakeOptions = {},
    ): string {
      const element =
        typeof container === 'string'
          ? document.querySelector<FakeContainer>(container)
          : container
      if (!element) {
        return ''
      }
      state.renders += 1
      const id = `widget-${state.renders}`
      element.setAttribute('data-turnstile-id', id)
      element.__turnstileOptions = options
      if (!element.querySelector('iframe[data-turnstile-test]')) {
        const iframe = document.createElement('iframe')
        iframe.setAttribute('data-turnstile-test', '')
        iframe.title = 'Turnstile'
        iframe.src = 'about:blank'
        element.appendChild(iframe)
      }
      const token = `fake-turnstile-token-${state.tokens++}`
      const input = createInput(element)
      input.value = token
      if (typeof options.callback === 'function') {
        options.callback(token)
      }
      return id
    }

    function findContainer(id: unknown): FakeContainer | null {
      if (id && typeof id !== 'string') {
        return id as FakeContainer
      }
      if (typeof id === 'string') {
        return document.querySelector<FakeContainer>(
          `[data-turnstile-id="${id}"]`,
        )
      }
      return document.querySelector<FakeContainer>('[data-turnstile-id]')
    }

    function autoRender() {
      document
        .querySelectorAll<FakeContainer>('.cf-turnstile')
        .forEach((container) => {
          if (container.hasAttribute('data-turnstile-id')) {
            return
          }
          const callbackName = container.getAttribute('data-callback')
          const callback =
            callbackName && typeof host[callbackName] === 'function'
              ? (host[callbackName] as (token: string) => void)
              : undefined
          render(container, { callback })
        })
    }

    host.turnstile = {
      render,
      reset(id?: unknown) {
        state.resets += 1
        const container = findContainer(id)
        if (container) {
          const input = container.querySelector<HTMLInputElement>(
            'input[name="cf-turnstile-response"]',
          )
          if (input) {
            input.value = ''
          }
        }
      },
      remove(id?: unknown) {
        state.resets += 1
        const container = findContainer(id)
        container?.querySelector('iframe[data-turnstile-test]')?.remove()
      },
      getResponse(id?: unknown) {
        const container = findContainer(id)
        return (
          container?.querySelector<HTMLInputElement>(
            'input[name="cf-turnstile-response"]',
          )?.value ?? ''
        )
      },
      ready(callback: () => void) {
        Promise.resolve().then(callback)
      },
      implicitRender() {
        autoRender()
      },
    }

    const start = () => {
      autoRender()
      new MutationObserver(autoRender).observe(document.documentElement, {
        childList: true,
        subtree: true,
      })
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', start)
    } else {
      start()
    }
  })
  await page.route(
    'https://challenges.cloudflare.com/turnstile/v0/api.js*',
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: '',
      })
    },
  )
}
