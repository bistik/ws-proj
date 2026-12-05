import { expect, test } from '@playwright/test'
import type { BrowserContext } from '@playwright/test'

import { signUp } from '../sign-up'
import { ADMIN_URL, API_URL } from '../urls'

// Creates a worksheet through the API with the session of the context.
// Returns the created row so a test can use the id.
async function createWorksheet(context: BrowserContext, title: string) {
  const res = await context.request.post(`${API_URL}/api/v1/worksheets`, {
    headers: { Origin: ADMIN_URL },
    data: { title },
  })
  expect(res.status()).toBe(201)
  return (await res.json()) as { id: string; title: string }
}

test('links the title cell to the worksheet detail page', async ({
  context,
  page,
}) => {
  await signUp(context, 'Title Link User')
  const worksheet = await createWorksheet(context, 'Title Link Worksheet')

  await page.goto('/worksheets')

  const cell = page
    .getByRole('table')
    .getByRole('cell', { name: 'Title Link Worksheet' })
  await expect(cell).toBeVisible()

  const link = cell.getByRole('link', { name: 'Title Link Worksheet' })
  await expect(link).toHaveAttribute('href', `/worksheets/${worksheet.id}`)
})

test('opens the worksheet detail page from the title link', async ({
  context,
  page,
}) => {
  await signUp(context, 'Title Nav User')
  const worksheet = await createWorksheet(context, 'Title Nav Worksheet')

  await page.goto('/worksheets')

  await page
    .getByRole('cell', { name: 'Title Nav Worksheet' })
    .getByRole('link', { name: 'Title Nav Worksheet' })
    .click()

  await expect(page).toHaveURL(new RegExp(`/worksheets/${worksheet.id}$`))
  await expect(
    page.getByRole('heading', { name: 'Title Nav Worksheet' }),
  ).toBeVisible()
})
