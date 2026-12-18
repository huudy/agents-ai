import { z } from 'zod'
import type { ToolRegistration } from '@agents/core'
import type { HttpFetchConfig, ToolResultWrapper } from './types.js'

/**
 * HTTP fetch input schema
 */
export const HttpFetchInputSchema = z.object({
  url: z.string().url().describe('URL to fetch'),
  method: z
    .enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])
    .optional()
    .default('GET')
    .describe('HTTP method'),
  headers: z.record(z.string()).optional().describe('Request headers'),
  body: z.string().optional().describe('Request body (for POST/PUT/PATCH)'),
  parseJson: z.boolean().optional().default(true).describe('Parse response as JSON'),
})

export type HttpFetchInput = z.infer<typeof HttpFetchInputSchema>

/**
 * HTTP response type
 */
export interface HttpResponse {
  status: number
  statusText: string
  headers: Record<string, string>
  body: unknown
  url: string
}

/**
 * Create an HTTP fetch tool
 */
export function createHttpFetchTool(config: HttpFetchConfig = {}): ToolRegistration {
  const {
    timeout = 30000,
    headers: defaultHeaders = {},
    userAgent = 'AgentBot/1.0',
    verbose = false,
  } = config

  return {
    definition: {
      name: 'http_fetch',
      description:
        'Makes HTTP requests to fetch data from URLs. Can retrieve web pages, API responses, or any HTTP resource.',
      parameters: {
        type: 'object',
        properties: {
          url: {
            type: 'string',
            description: 'The URL to fetch',
          },
          method: {
            type: 'string',
            enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
            description: 'HTTP method (default: GET)',
          },
          headers: {
            type: 'object',
            additionalProperties: { type: 'string' },
            description: 'Request headers',
          },
          body: {
            type: 'string',
            description: 'Request body for POST/PUT/PATCH requests',
          },
          parseJson: {
            type: 'boolean',
            description: 'Parse response as JSON (default: true)',
          },
        },
        required: ['url'],
      },
    },
    execute: async (
      args: Record<string, unknown>
    ): Promise<ToolResultWrapper<HttpResponse>> => {
      try {
        const input = HttpFetchInputSchema.parse(args)

        if (verbose) {
          console.log(`[HttpFetch] ${input.method} ${input.url}`)
        }

        const controller = new AbortController()
        const timeoutId = setTimeout(() => controller.abort(), timeout)

        try {
          const response = await fetch(input.url, {
            method: input.method,
            headers: {
              'User-Agent': userAgent,
              ...defaultHeaders,
              ...input.headers,
            },
            body: input.body,
            signal: controller.signal,
          })

          clearTimeout(timeoutId)

          // Extract response headers
          const responseHeaders: Record<string, string> = {}
          response.headers.forEach((value, key) => {
            responseHeaders[key] = value
          })

          // Parse body
          let body: unknown
          const contentType = response.headers.get('content-type') || ''

          if (input.parseJson && contentType.includes('application/json')) {
            body = await response.json()
          } else {
            body = await response.text()
            // Truncate large text responses
            if (typeof body === 'string' && body.length > 50000) {
              body = body.slice(0, 50000) + '\n... [truncated]'
            }
          }

          const result: HttpResponse = {
            status: response.status,
            statusText: response.statusText,
            headers: responseHeaders,
            body,
            url: response.url,
          }

          if (verbose) {
            console.log(`[HttpFetch] Response: ${response.status} ${response.statusText}`)
          }

          return {
            success: true,
            data: result,
          }
        } catch (error) {
          clearTimeout(timeoutId)
          throw error
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error'
        return {
          success: false,
          error: `HTTP request failed: ${errorMessage}`,
        }
      }
    },
  }
}
