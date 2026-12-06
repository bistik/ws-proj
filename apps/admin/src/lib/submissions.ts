import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from './auth'

// One submission row of the owned submissions list.
export type Submission = {
  id: string
  worksheetId: string
  worksheetTitle: string
  submitterName: string
  status: string
  createdAt: string
  updatedAt: string
  submittedAt: string | null
  gradedAt: string | null
}

// Server only. Forwards the incoming cookie header to the API. The
// API returns the submissions to the active worksheets of the user,
// not the submissions made by the user. The limit of 100 matches the
// API maximum, so the table shows up to 100 rows. Null on an API
// error, so the page can show an empty table.
export const listSubmissions = createServerFn({ method: 'GET' }).handler(
  async () => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(`${API_URL}/api/v1/submissions?limit=100`, {
        headers: cookie ? { cookie } : {},
      })
    } catch (error) {
      console.error('list submissions failed: the API request threw', error)
      return null
    }
    if (!res.ok) {
      console.error(
        `list submissions failed: the API answered ${res.status} ${res.statusText}`,
      )
      return null
    }
    return (await res.json()) as {
      submissions: Submission[]
      total: number
    }
  },
)
