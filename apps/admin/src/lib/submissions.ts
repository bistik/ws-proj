import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from './auth'

// One submission row of the submissions list.
export type Submission = {
  id: string
  worksheetId: string
  userId: string
  submitterName: string
  status: string
  createdAt: string
  updatedAt: string
  submittedAt: string | null
  gradedAt: string | null
}

// Server only. Forwards the incoming cookie header to the API. The
// API lists the submissions of one worksheet: the owner sees all
// rows, every other user sees the own row only. The limit of 100
// matches the API maximum, so the table shows up to 100 rows. Null on
// an API error, so the page can show an empty table.
export const listSubmissions = createServerFn({ method: 'GET' })
  .validator((input: { worksheetId: string }) => input)
  .handler(async ({ data }) => {
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(
        `${API_URL}/api/v1/worksheets/${encodeURIComponent(data.worksheetId)}/submissions?limit=100`,
        { headers: cookie ? { cookie } : {} },
      )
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
    return (await res.json()) as { submissions: Submission[]; total: number }
  })
