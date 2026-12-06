import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

import { signUp } from '../sign-up'

type FocusStyles = {
  matchesFocusVisible: boolean
  outlineStyle: string
  outlineWidth: string
  boxShadow: string
}

// The browser applies :focus-visible only after keyboard navigation.
// Press Tab until the target element is the active element.
async function focusWithTab(page: Page, locator: Locator) {
  for (let i = 0; i < 30; i++) {
    const isTarget = await locator.evaluate(
      (el) => el === document.activeElement,
    )
    if (isTarget) return
    await page.keyboard.press('Tab')
  }
  throw new Error('Tab focus did not reach the target element')
}

async function readFocusStyles(locator: Locator): Promise<FocusStyles> {
  return locator.evaluate((el) => {
    const styles = getComputedStyle(el)
    return {
      matchesFocusVisible: el.matches(':focus-visible'),
      outlineStyle: styles.outlineStyle,
      outlineWidth: styles.outlineWidth,
      boxShadow: styles.boxShadow,
    }
  })
}

// Chromium paints its UA default ring as an outline with style
// `auto`. An indicator added by the app is a `solid` outline or a
// Tailwind ring, which Tailwind paints as a box shadow.
function hasStyledIndicator(styles: FocusStyles) {
  const outline =
    styles.outlineStyle === 'solid' && styles.outlineWidth !== '0px'
  return outline || styles.boxShadow !== 'none'
}

async function expectFocusIndicator(page: Page, locator: Locator) {
  await focusWithTab(page, locator)
  const styles = await readFocusStyles(locator)
  expect(styles.matchesFocusVisible).toBe(true)
  expect(hasStyledIndicator(styles)).toBe(true)
}

test('shows a focus indicator on the Worksheets link after keyboard focus', async ({
  context,
  page,
}) => {
  await signUp(context, 'Focus User')

  await page.goto('/dashboard')

  await expectFocusIndicator(
    page,
    page.getByRole('banner').getByRole('link', { name: 'Worksheets' }),
  )
})

test('shows a focus indicator on the Submissions link after keyboard focus', async ({
  context,
  page,
}) => {
  await signUp(context, 'Focus User')

  await page.goto('/dashboard')

  await expectFocusIndicator(
    page,
    page.getByRole('banner').getByRole('link', { name: 'Submissions' }),
  )
})

test('shows a focus indicator on the navbar avatar button after keyboard focus', async ({
  context,
  page,
}) => {
  await signUp(context, 'Focus User')

  await page.goto('/dashboard')

  await expectFocusIndicator(page, page.getByRole('banner').getByRole('button'))
})
