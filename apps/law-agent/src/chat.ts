import { type LegalKnowledgeBase, quoteSimilarity } from '@agents/legal-kb'
import type Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import {
  type ExamQuestion,
  buildContext,
  questionContent,
  renderContext,
  renderQuestion,
} from './context.js'
import { type Citation, DEFAULT_MODEL, type MessagesClient, responseJson } from './explain.js'
import { CHAT_SCHEMA, CHAT_SYSTEM } from './prompts.js'

/** Follow-up questions allowed per exam question. The client app enforces it too. */
export const MAX_FOLLOW_UPS = 3
const MAX_MESSAGE_CHARS = 500

export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface ChatRequest {
  question: ExamQuestion
  /** Summary of the stored explanation, so answers stay consistent with it */
  explanationSummary?: string
  /** Earlier follow-ups about this question (user/assistant pairs) */
  history: ChatTurn[]
  message: string
}

export interface ChatAnswer {
  answer: string
  citations: Citation[]
  outOfScope: boolean
  /**
   * True when the model made legal claims whose citations could not be verified. Answers without
   * citations (e.g. about didactics or the picture) are not unverified: nothing was claimed as law.
   */
  unverified: boolean
}

const RawChat = z.object({
  answer: z.string(),
  citations: z.array(z.object({ ref: z.string(), quote: z.string() })),
  outOfScope: z.boolean(),
})

export function validateChatRequest(request: ChatRequest): void {
  const asked = request.history.filter((t) => t.role === 'user').length
  if (asked >= MAX_FOLLOW_UPS)
    throw new ChatLimitError(`Limit ${MAX_FOLLOW_UPS} pytań na to pytanie`)
  if (request.message.trim() === '') throw new Error('Empty message')
  if (request.message.length > MAX_MESSAGE_CHARS)
    throw new Error(`Message longer than ${MAX_MESSAGE_CHARS} chars`)
}

export class ChatLimitError extends Error {
  override name = 'ChatLimitError'
}

export async function answerFollowUp(
  client: MessagesClient,
  kb: LegalKnowledgeBase,
  request: ChatRequest,
  model = DEFAULT_MODEL,
): Promise<ChatAnswer> {
  validateChatRequest(request)
  // Retrieval also uses the new message, so follow-ups about related rules find their provisions.
  const context = buildContext(kb, request.question, request.message)

  const intro = [
    renderQuestion(request.question),
    request.explanationSummary ? `Wyjaśnienie: ${request.explanationSummary}` : '',
    `Fragmenty przepisów:\n${renderContext(context)}`,
  ]
    .filter(Boolean)
    .join('\n\n')

  const messages: Anthropic.MessageParam[] = [
    { role: 'user', content: questionContent(request.question, intro) },
    { role: 'assistant', content: 'Rozumiem. Odpowiem na pytania o to pytanie egzaminacyjne.' },
    ...request.history.map((t) => ({ role: t.role, content: t.content })),
    { role: 'user', content: request.message },
  ]

  const message = await client.messages.create({
    model,
    max_tokens: 4000,
    system: [{ type: 'text', text: CHAT_SYSTEM, cache_control: { type: 'ephemeral' } }],
    messages,
    output_config: { format: { type: 'json_schema', schema: CHAT_SCHEMA } },
  })
  const raw = RawChat.parse(responseJson(message))

  const citations: Citation[] = []
  for (const c of raw.citations) {
    const source = context.find((x) => x.ref === c.ref)
    if (source && quoteSimilarity(c.quote, source.chunk.text) >= 0.9) {
      citations.push({
        citation: source.chunk.citation,
        quote: c.quote,
        legalStateDate: source.legalStateDate,
        pendingAmendments: source.pendingAmendments,
      })
    }
  }

  return {
    answer: raw.answer,
    citations,
    outOfScope: raw.outOfScope,
    unverified: !raw.outOfScope && citations.length < raw.citations.length,
  }
}
