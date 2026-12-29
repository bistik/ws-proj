import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

import { API_URL } from '@/lib/auth'

// One LLM call audit row from the API.
export type LlmCall = {
  id: string
  userId: string
  kind: string
  worksheetId: string
  sourceQuestionId: string
  resultQuestionId: string | null
  model: string
  status: string
  inputTokens: number | null
  outputTokens: number | null
  durationMs: number | null
  createdAt: string
}

export type ListLlmCallsResult = {
  llmCalls: LlmCall[]
  page: number
  limit: number
  total: number
}

type ListLlmCallsInput = {
  page: number
  limit: number
  order: 'asc' | 'desc'
}

// Server only. Lists one page of LLM calls and forwards the cookie header.
// Null on any API error, so the page can show its own message.
export const listLlmCalls = createServerFn({ method: 'GET' })
  .validator((input: ListLlmCallsInput) => input)
  .handler(async ({ data }): Promise<ListLlmCallsResult | null> => {
    const query = new URLSearchParams({
      page: String(data.page),
      limit: String(data.limit),
      order: data.order,
    })
    const cookie = getRequest().headers.get('cookie')
    let res: Response
    try {
      res = await fetch(`${API_URL}/api/v1/llm-calls?${query}`, {
        headers: cookie ? { cookie } : {},
      })
    } catch (error) {
      console.error('list llm calls failed: the API request threw', error)
      return null
    }
    if (!res.ok) {
      console.error(
        `list llm calls failed: the API answered ${res.status} ${res.statusText}`,
      )
      return null
    }
    try {
      return (await res.json()) as ListLlmCallsResult
    } catch (error) {
      console.error('list llm calls failed: not JSON', error)
      return null
    }
  })
