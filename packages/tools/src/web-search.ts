import type { ToolRegistration } from '@agents/core'
import { z } from 'zod'
import type { ToolResultWrapper, WebSearchConfig } from './types.js'

/**
 * Web search input schema
 */
export const WebSearchInputSchema = z.object({
  query: z.string().describe('Search query'),
  maxResults: z.number().min(1).max(10).optional().describe('Maximum number of results'),
})

export type WebSearchInput = z.infer<typeof WebSearchInputSchema>

/**
 * Search result type
 */
export interface SearchResult {
  title: string
  url: string
  snippet: string
  score?: number
}

/**
 * Search with Tavily API
 */
async function searchWithTavily(
  query: string,
  apiKey: string,
  maxResults: number,
): Promise<SearchResult[]> {
  const response = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      max_results: maxResults,
      include_answer: false,
      include_raw_content: false,
    }),
  })

  if (!response.ok) {
    throw new Error(`Tavily API error: ${response.status}`)
  }

  const data = (await response.json()) as {
    results?: { title: string; url: string; content: string; score?: number }[]
  }
  return (data.results ?? []).map((r) => ({
    title: r.title,
    url: r.url,
    snippet: r.content,
    ...(r.score !== undefined && { score: r.score }),
  }))
}

/**
 * Search with Serper API
 */
async function searchWithSerper(
  query: string,
  apiKey: string,
  maxResults: number,
): Promise<SearchResult[]> {
  const response = await fetch('https://google.serper.dev/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-KEY': apiKey,
    },
    body: JSON.stringify({
      q: query,
      num: maxResults,
    }),
  })

  if (!response.ok) {
    throw new Error(`Serper API error: ${response.status}`)
  }

  const data = (await response.json()) as {
    organic?: { title: string; link: string; snippet: string }[]
  }
  return (data.organic ?? []).map((r) => ({
    title: r.title,
    url: r.link,
    snippet: r.snippet,
  }))
}

/**
 * Search with Brave Search API
 */
async function searchWithBrave(
  query: string,
  apiKey: string,
  maxResults: number,
): Promise<SearchResult[]> {
  const params = new URLSearchParams({
    q: query,
    count: maxResults.toString(),
  })

  const response = await fetch(`https://api.search.brave.com/res/v1/web/search?${params}`, {
    headers: {
      Accept: 'application/json',
      'X-Subscription-Token': apiKey,
    },
  })

  if (!response.ok) {
    throw new Error(`Brave API error: ${response.status}`)
  }

  const data = (await response.json()) as {
    web?: { results?: { title: string; url: string; description: string }[] }
  }
  return (data.web?.results ?? []).map((r) => ({
    title: r.title,
    url: r.url,
    snippet: r.description,
  }))
}

/**
 * Create a web search tool
 */
export function createWebSearchTool(config: WebSearchConfig = {}): ToolRegistration {
  const { engine = 'tavily', maxResults: defaultMaxResults = 5, verbose = false } = config

  // Get API key from config or environment
  const getApiKey = (): string => {
    if (config.apiKey) return config.apiKey
    const envKey = {
      tavily: 'TAVILY_API_KEY',
      serper: 'SERPER_API_KEY',
      brave: 'BRAVE_API_KEY',
    }[engine]
    const key = process.env[envKey]
    if (!key) {
      throw new Error(
        `Missing API key: set ${envKey} environment variable or provide apiKey in config`,
      )
    }
    return key
  }

  return {
    definition: {
      name: 'web_search',
      description:
        'Searches the web for information. Use this to find current information, facts, news, or any topic you need to research.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'The search query',
          },
          maxResults: {
            type: 'number',
            description: 'Maximum number of results (1-10)',
            minimum: 1,
            maximum: 10,
          },
        },
        required: ['query'],
      },
    },
    execute: async (args: Record<string, unknown>): Promise<ToolResultWrapper<SearchResult[]>> => {
      try {
        const { query, maxResults = defaultMaxResults } = WebSearchInputSchema.parse(args)
        const apiKey = getApiKey()

        if (verbose) {
          console.log(`[WebSearch] Searching: "${query}" (engine: ${engine})`)
        }

        let results: SearchResult[]
        switch (engine) {
          case 'tavily':
            results = await searchWithTavily(query, apiKey, maxResults)
            break
          case 'serper':
            results = await searchWithSerper(query, apiKey, maxResults)
            break
          case 'brave':
            results = await searchWithBrave(query, apiKey, maxResults)
            break
          default:
            throw new Error(`Unknown search engine: ${engine}`)
        }

        if (verbose) {
          console.log(`[WebSearch] Found ${results.length} results`)
        }

        return {
          success: true,
          data: results,
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error'
        return {
          success: false,
          error: `Search failed: ${errorMessage}`,
        }
      }
    },
  }
}
