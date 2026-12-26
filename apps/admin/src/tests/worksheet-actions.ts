import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

import { openActionsMenu, waitForHydration } from './hydration'

// Opens the Actions menu of one worksheet row and selects the copy item.
export async function clickCopyWorksheet(page: Page, row: Locator) {
  await openActionsMenu(page, row)
  const copyItem = page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Copy worksheet', exact: true })
  await expect(copyItem).toBeVisible()
  await waitForHydration(page, copyItem)
  await copyItem.click()
}
