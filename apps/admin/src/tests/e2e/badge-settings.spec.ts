import { expect, test } from '../badge-fixture'
import type { BrowserContext, Page } from '@playwright/test'

import { signUp } from '../sign-up'
import { openActionsMenu, waitForHydration } from '../hydration'
import { toasterList } from '../toaster'
import { ADMIN_URL, API_URL } from '../urls'

// Small 1x1 PNG file for badge uploads.
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

type Badge = {
  id: string
  title: string
  url: string
}

type BadgeSetting = {
  completionBadgeId: string
  silverBadgeId: string
  goldBadgeId: string
}

// Creates one badge through the API with the session of the context.
async function createBadge(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/badges`, {
    headers: { Origin: ADMIN_URL },
    multipart: {
      title,
      image: {
        name: 'badge.png',
        mimeType: 'image/png',
        buffer: Buffer.from(PNG_BASE64, 'base64'),
      },
    },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as Badge
}

// Reads the shared badge setting through the API with the session of
// the context.
async function getSetting(context: BrowserContext) {
  const res = await context.request.get(`${API_URL}/api/v1/badge-settings`, {
    headers: { Origin: ADMIN_URL },
  })
  expect(res.status()).toBe(200)
  const body = (await res.json()) as {
    badgeSetting: BadgeSetting | null
  }
  return body.badgeSetting
}

// The completion, silver, and gold pickers of the settings section.
function completionPicker(page: Page) {
  return page.getByRole('combobox', { name: /completion badge/i })
}

function silverPicker(page: Page) {
  return page.getByRole('combobox', { name: /silver badge/i })
}

function goldPicker(page: Page) {
  return page.getByRole('combobox', { name: /gold badge/i })
}

// The save button of the settings section.
function saveButton(page: Page) {
  return page.getByRole('button', { name: /save/i })
}

// Waits for the settings section and its hydrated pickers.
async function waitForSettings(page: Page) {
  await expect(
    page.getByRole('heading', { name: 'Worksheet reward badges' }),
  ).toBeVisible()
  const picker = completionPicker(page)
  await expect(picker).toBeVisible()
  await waitForHydration(page, picker)
}

// Picks the three roles in the settings section.
async function pickSetting(page: Page, setting: BadgeSetting) {
  await completionPicker(page).selectOption(setting.completionBadgeId)
  await silverPicker(page).selectOption(setting.silverBadgeId)
  await goldPicker(page).selectOption(setting.goldBadgeId)
}

// Saves the three picks and waits until the API returns the new setting.
async function saveAndWait(page: Page, expected: BadgeSetting) {
  const button = saveButton(page)
  await expect(button).toBeEnabled()
  await button.click()
  await expect
    .poll(
      async () => {
        const res = await page
          .context()
          .request.get(`${API_URL}/api/v1/badge-settings`, {
            headers: { Origin: ADMIN_URL },
          })
        if (res.status() !== 200) {
          return null
        }
        const body = (await res.json()) as {
          badgeSetting: BadgeSetting | null
        }
        return body.badgeSetting
      },
      { timeout: 10_000 },
    )
    .toEqual(expected)
}

// Asserts the three pickers show the expected badge ids.
async function expectSettingValues(page: Page, setting: BadgeSetting) {
  await expect(completionPicker(page)).toHaveValue(setting.completionBadgeId)
  await expect(silverPicker(page)).toHaveValue(setting.silverBadgeId)
  await expect(goldPicker(page)).toHaveValue(setting.goldBadgeId)
}

test('shows the empty state and explains the shared setting', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Setting Empty', 'admin')

  await page.goto('/badges')

  await expect(
    page.getByRole('heading', { name: 'Worksheet reward badges' }),
  ).toBeVisible()
  await expect(
    page.getByText(/at least three badges|fewer than three badges/i),
  ).toBeVisible()
  await expect(page.getByText(/shared by all worksheets/i)).toBeVisible()
  await expect(page.getByText(/future completions/i)).toBeVisible()
  await expect(page.getByText(/earned badges do not change/i)).toBeVisible()
  const addBadge = page
    .getByRole('link', { name: /add badge|create badge/i })
    .first()
  await expect(addBadge).toBeVisible()
  await expect(addBadge).toHaveAttribute('href', '/badges/new')
  await expect(saveButton(page)).toBeDisabled()
})

test('saves the setting and shows it after a reload', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Setting Save', 'admin')
  const completion = await createBadge(context, 'Completion badge')
  const silver = await createBadge(context, 'Silver badge')
  const gold = await createBadge(context, 'Gold badge')
  const setting: BadgeSetting = {
    completionBadgeId: completion.id,
    silverBadgeId: silver.id,
    goldBadgeId: gold.id,
  }

  await page.goto('/badges')
  await waitForSettings(page)
  await expect(completionPicker(page)).toContainText('Completion badge')
  await expect(completionPicker(page)).toContainText('Silver badge')
  await expect(completionPicker(page)).toContainText('Gold badge')
  await pickSetting(page, setting)
  await saveAndWait(page, setting)

  await page.reload()
  await waitForSettings(page)
  await expectSettingValues(page, setting)
})

test('changes the saved setting', async ({ context, page }) => {
  await signUp(context, 'Badge Setting Change', 'admin')
  const first = await createBadge(context, 'First badge')
  const second = await createBadge(context, 'Second badge')
  const third = await createBadge(context, 'Third badge')
  const fourth = await createBadge(context, 'Fourth badge')
  const initial: BadgeSetting = {
    completionBadgeId: first.id,
    silverBadgeId: second.id,
    goldBadgeId: third.id,
  }
  const replacement: BadgeSetting = {
    completionBadgeId: fourth.id,
    silverBadgeId: second.id,
    goldBadgeId: third.id,
  }

  await page.goto('/badges')
  await waitForSettings(page)
  await pickSetting(page, initial)
  await saveAndWait(page, initial)
  await pickSetting(page, replacement)
  await saveAndWait(page, replacement)

  await page.reload()
  await waitForSettings(page)
  await expectSettingValues(page, replacement)
})

test('disables save and shows an error for a duplicate badge', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Setting Duplicate', 'admin')
  const completion = await createBadge(context, 'Duplicate completion')
  const silver = await createBadge(context, 'Duplicate silver')
  const gold = await createBadge(context, 'Duplicate gold')

  await page.goto('/badges')
  await waitForSettings(page)
  const save = saveButton(page)
  await expect(save).toBeDisabled()

  await completionPicker(page).selectOption(completion.id)
  await silverPicker(page).selectOption(silver.id)
  await goldPicker(page).selectOption(gold.id)
  await expect(save).toBeEnabled()

  await silverPicker(page).selectOption(completion.id)
  await expect(save).toBeDisabled()
  await expect(
    page.getByText(/different|unique|distinct|same badge|used once/i).first(),
  ).toBeVisible()
})

test('shows a message when fewer than three badges exist', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Setting Few', 'admin')
  await createBadge(context, 'Only first')
  await createBadge(context, 'Only second')

  await page.goto('/badges')
  await waitForSettings(page)

  await expect(
    page.getByText(/at least three|fewer than three|three badges|one more badge/i),
  ).toBeVisible()
  await expect(completionPicker(page)).toContainText('Only first')
  await expect(completionPicker(page)).toContainText('Only second')
  await expect(saveButton(page)).toBeDisabled()
  await expect(
    page.getByRole('link', { name: /add badge|create badge/i }).first(),
  ).toHaveAttribute('href', '/badges/new')
})

test('shows the delete error for a badge used in the setting', async ({
  context,
  page,
}) => {
  await signUp(context, 'Badge Setting Delete', 'admin')
  const completion = await createBadge(context, 'Protected badge')
  const silver = await createBadge(context, 'Delete silver badge')
  const gold = await createBadge(context, 'Delete gold badge')
  const setting: BadgeSetting = {
    completionBadgeId: completion.id,
    silverBadgeId: silver.id,
    goldBadgeId: gold.id,
  }

  await page.goto('/badges')
  await waitForSettings(page)
  await pickSetting(page, setting)
  await saveAndWait(page, setting)

  const row = page
    .getByRole('table')
    .locator('tbody tr')
    .filter({ hasText: 'Protected badge' })
  await openActionsMenu(page, row)
  const deleteItem = page
    .getByRole('menu')
    .getByRole('menuitem', { name: /delete badge/i })
  await expect(deleteItem).toBeVisible()
  await waitForHydration(page, deleteItem)
  await deleteItem.click()

  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toBeVisible()
  const confirm = dialog.getByRole('button', { name: /delete/i })
  await waitForHydration(page, confirm)
  await confirm.click()

  await expect(
    toasterList(page).getByText(/used|in use|setting|cannot delete/i),
  ).toBeVisible()
  await expect(
    row.getByRole('cell', { name: 'Protected badge', exact: true }),
  ).toBeVisible()
})
