import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

// React attaches its props to an element only after hydration.
// Before that, a click never reaches the React handler.
export async function waitForHydration(page: Page, element: Locator) {
  const handle = await element.elementHandle()
  await page.waitForFunction(
    (node: HTMLElement | SVGElement) =>
      Object.keys(node).some((key) => key.startsWith('__reactProps$')),
    handle,
  )
}

// Opens the Actions menu of one table row. The trigger needs
// hydration, so the wait comes before the first click. The menu
// content is portaled to the document body.
export async function openActionsMenu(page: Page, row: Locator) {
  const trigger = row.getByRole('button', { name: /actions/i })
  await waitForHydration(page, trigger)
  await trigger.click()
  await expect(page.getByRole('menu')).toBeVisible()
}
