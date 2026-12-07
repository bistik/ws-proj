import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { signUp } from '../sign-up'

// The title field of the create form. The label is the anchor, like
// the sign-in form fields.
function titleField(page: Page) {
  return page.getByLabel(/title/i)
}

// The submit button of the create form. The name is free within these
// three verbs.
function submitButton(page: Page) {
  return page.getByRole('button', { name: /create|save|submit/i })
}

// The list element that sonner renders for the toasts of one
// position. Sonner renders it only while a toast is visible.
function toasterList(page: Page) {
  return page.locator('ol[data-sonner-toaster]')
}

// React attaches its props to the form only after hydration. Before
// that, a fill never reaches the form state, and a click submits the
// form natively.
async function waitForHydration(page: Page) {
  await page.waitForFunction(() => {
    const form = document.querySelector('form')
    return (
      form !== null &&
      Object.keys(form).some((key) => key.startsWith('__reactProps$'))
    )
  })
}

test('shows the toast at the top-center of the screen', async ({
  context,
  page,
}) => {
  await signUp(context, 'Toast Position')

  await page.goto('/worksheets/new')
  await waitForHydration(page)
  await titleField(page).fill('E2E Toast Position Worksheet')
  await submitButton(page).click()

  // The create action confirms with a toast. The toast keeps the
  // toaster list mounted while it is visible.
  await expect(page.getByText(/worksheet.*created/i)).toBeVisible()
  const list = toasterList(page)
  await expect(list).toHaveCount(1)

  // Sonner marks the active position on the list element.
  await expect(list).toHaveAttribute('data-y-position', 'top')
  await expect(list).toHaveAttribute('data-x-position', 'center')

  // The visual position matches the top-center of the viewport.
  const viewport = page.viewportSize()
  if (viewport === null) {
    throw new Error('the page has no viewport')
  }
  const box = await list.boundingBox()
  if (box === null) {
    throw new Error('the toaster list has no bounding box')
  }
  const centerX = box.x + box.width / 2
  const centerY = box.y + box.height / 2
  expect(centerX).toBeGreaterThan(viewport.width * 0.4)
  expect(centerX).toBeLessThan(viewport.width * 0.6)
  expect(centerY).toBeLessThan(viewport.height / 2)
})
