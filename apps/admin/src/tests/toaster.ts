import type { Locator, Page } from '@playwright/test'

// The list element that sonner renders for the toasts of one
// position. Sonner mounts it only while a toast is visible.
export function toasterList(page: Page): Locator {
  return page.locator('ol[data-sonner-toaster]')
}
