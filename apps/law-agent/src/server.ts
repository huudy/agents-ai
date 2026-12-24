import { timingSafeEqual } from 'node:crypto'
import { type LegalKnowledgeBase, loadKnowledgeBase } from '@agents/legal-kb'
import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { ChatLimitError, answerFollowUp } from './chat.js'
import { IMAGE_MEDIA_TYPES } from './context.js'
import { type MessagesClient, explainQuestion } from './explain.js'

/**
 * HTTP API for backend-to-backend calls (e.g. elka-instruktor's API routes).
 * Users never call it directly: the caller authenticates users, checks entitlements and
 * limits, then calls this service with a shared SERVICE_TOKEN.
 */

/** Decoded size limit for a question picture (the Messages API allows 5 MB per image). */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
/** Room for a base64 picture (4/3 of its size) plus the rest of the request. */
const MAX_BODY_BYTES = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 64 * 1024

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

const Image = z.union([
  z
    .object({
      mediaType: z.enum(IMAGE_MEDIA_TYPES),
      data: z.string().min(1).regex(BASE64, 'Image data must be base64 without a data: prefix'),
    })
    .strict()
    .refine((image) => decodedBytes(image.data) <= MAX_IMAGE_BYTES, {
      message: `Image larger than ${MAX_IMAGE_BYTES} bytes`,
    }),
  z
    .object({
      url: z
        .string()
        .max(2048)
        .url()
        .refine((url) => url.startsWith('https://'), 'Image URL must use https'),
    })
    .strict(),
])

const Question = z.object({
  id: z.string().min(1).max(128),
  text: z.string().min(1).max(4000),
  answers: z.record(z.string().max(1000)),
  correctAnswers: z.array(z.string().max(8)).min(1),
  legalBasis: z.string().max(20000).optional(),
  image: Image.optional(),
})

const ExplainBody = z.object({ question: Question })
const ChatBody = z.object({
  question: Question,
  explanationSummary: z.string().max(4000).optional(),
  history: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(4000) }))
    .max(10),
  message: z.string().max(500),
})

export interface ServerDeps {
  kb: LegalKnowledgeBase
  client: MessagesClient
  token: string
  log?: (line: string) => void
}

export function createHandler(deps: ServerDeps): (request: Request) => Promise<Response> {
  const log = deps.log ?? ((line: string) => console.log(line))
  const expected = Buffer.from(`Bearer ${deps.token}`)

  const authorized = (request: Request) => {
    const given = Buffer.from(request.headers.get('authorization') ?? '')
    return given.length === expected.length && timingSafeEqual(given, expected)
  }

  return async (request) => {
    const started = Date.now()
    const { pathname } = new URL(request.url)
    let status = 500
    try {
      const response = await route(request, pathname)
      status = response.status
      return response
    } finally {
      // Structured access log without request content (it may contain user text).
      log(
        JSON.stringify({
          method: request.method,
          path: pathname,
          status,
          ms: Date.now() - started,
        }),
      )
    }
  }

  async function route(request: Request, pathname: string): Promise<Response> {
    if (request.method === 'GET' && pathname === '/health') {
      return Response.json({
        status: 'ok',
        acts: deps.kb.acts.map((a) => ({
          id: a.act.sourceId,
          legalStateDate: a.act.legalStateDate,
        })),
      })
    }
    if (request.method !== 'POST') return error(404, 'Not found')
    if (!authorized(request)) return error(401, 'Unauthorized')

    const body = await readJson(request)
    if (body === undefined)
      return error(413, `Body too large or not JSON (max ${MAX_BODY_BYTES} bytes)`)

    try {
      if (pathname === '/v1/explain') {
        const input = ExplainBody.parse(body)
        return Response.json(
          await explainQuestion(deps.client, deps.kb, stripUndefined(input.question)),
        )
      }
      if (pathname === '/v1/chat') {
        const input = ChatBody.parse(body)
        return Response.json(
          await answerFollowUp(deps.client, deps.kb, {
            question: stripUndefined(input.question),
            history: input.history,
            message: input.message,
            ...(input.explanationSummary !== undefined && {
              explanationSummary: input.explanationSummary,
            }),
          }),
        )
      }
      return error(404, 'Not found')
    } catch (err) {
      if (err instanceof z.ZodError) return error(400, 'Invalid request', err.issues)
      if (err instanceof ChatLimitError) return error(429, err.message)
      if (err instanceof Anthropic.RateLimitError) return error(503, 'Model busy, retry later')
      if (err instanceof Anthropic.APIError)
        return error(502, `Model error ${err.status ?? ''}`.trim())
      throw err
    }
  }
}

async function readJson(request: Request): Promise<unknown> {
  const text = await request.text()
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function error(status: number, message: string, details?: unknown): Response {
  return Response.json({ error: message, ...(details !== undefined && { details }) }, { status })
}

function stripUndefined<T extends { legalBasis?: string | undefined; image?: unknown }>(q: T) {
  const { legalBasis, image, ...rest } = q
  return {
    ...rest,
    ...(legalBasis !== undefined && { legalBasis }),
    ...(image !== undefined && { image: image as NonNullable<T['image']> }),
  }
}

function decodedBytes(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0
  return Math.floor((base64.length * 3) / 4) - padding
}

if (import.meta.main) {
  const token = process.env['SERVICE_TOKEN']
  if (!token || token.length < 32) throw new Error('SERVICE_TOKEN (min 32 chars) is required')
  const kb = loadKnowledgeBase(undefined, { packs: ['driving'] })
  const handler = createHandler({
    kb,
    client: new Anthropic({ timeout: 60_000, maxRetries: 2 }),
    token,
  })
  const server = Bun.serve({ port: Number(process.env['PORT'] ?? 8787), fetch: handler })
  console.log(
    `law-agent listening on :${server.port} (${kb.acts.length} acts, ${kb.index.size} chunks)`,
  )
}
