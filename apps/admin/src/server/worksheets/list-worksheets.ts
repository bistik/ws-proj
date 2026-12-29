import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

import type { Worksheet } from './get-worksheet'

// Sort orders of the API list endpoint.
export type ListWorksheetsOrder =
  'asc' | 'desc' | 'latest_submission' | 'position'

export type ListWorksheetsInput = {
  page: number
  limit: number
  hasSubmissions: boolean
  order: ListWorksheetsOrder
}

// One row of the list, with the submission count and owner fields of the worksheet.
export type WorksheetWithSubmissions = Worksheet & {
  submissionCount: number
  ownerName: string
  ownerEmail: string
}

export type ListWorksheetsResult = {
  worksheets: WorksheetWithSubmissions[]
  total: number
}

// Server only. Forwards the incoming cookie header to the API. The
// API filters by owner and hides soft-deleted worksheets. Null on an
// API error, so the page can show an empty table.
export const listWorksheets = createServerFn({ method: 'GET' })
  .validator((input: ListWorksheetsInput) => input)
  .handler(async ({ data }) => {
    const query = new URLSearchParams({
      page: String(data.page),
      limit: String(data.limit),
      hasSubmissions: String(data.hasSubmissions),
      order: data.order,
    })
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(`${API_URL}/api/v1/worksheets?${query}`, {
        headers: cookie ? { cookie } : {},
      })
    } catch (error) {
      console.error('list worksheets failed: the API request threw', error)
      return null
    }
    if (!res.ok) {
      console.error(
        `list worksheets failed: the API answered ${res.status} ${res.statusText}`,
      )
      return null
    }
    return (await res.json()) as ListWorksheetsResult
  })
