import { type LegalKnowledgeBase, quoteSimilarity } from '@agents/legal-kb'
import type Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import {
  type ContextChunk,
  type ExamQuestion,
  buildContext,
  questionContent,
  renderContext,
  renderQuestion,
} from './context.js'
import { EXPLAIN_SYSTEM, EXPLANATION_SCHEMA } from './prompts.js'

export const DEFAULT_MODEL = process.env['LAW_AGENT_MODEL'] ?? 'claude-opus-5-5'

/** A quote counts as verbatim when this share of its word trigrams is found in the provision. */
const QUOTE_MATCH = 0.9

const RawExplanation = z.object({
  summary: z.string(),
  options: z.array(z.object({ key: z.string(), isCorrect: z.boolean(), why: z.string() })),
  citations: z.array(z.object({ ref: z.string(), quote: z.string() })),
  basis: z.enum(['law', 'general']),
  keyMatchesLaw: z.boolean(),
  confidence: z.enum(['high', 'low']),
  note: z.string(),
})
type RawExplanation = z.infer<typeof RawExplanation>

export interface Citation {
  citation: string
  quote: string
  legalStateDate: string
  /** Amending acts published after the legal-state date of this act */
  pendingAmendments: number
}

export interface Explanation {
  questionId: string
  summary: string
  options: { key: string; isCorrect: boolean; why: string }[]
  citations: Citation[]
  /**
   * "law": the answer follows from legal provisions (a verified citation is required);
   * "general": the topic is not regulated by law (didactics, psychology, physics, vehicle
   * technique) and is explained from expert knowledge, without a legal basis.
   */
  basis: 'law' | 'general'
  /** "verified": every check passed; "flagged": needs human review before showing to users */
  status: 'verified' | 'flagged'
  flags: string[]
  model: string
  generatedAt: string
}

/** Request parameters for one explanation; shared by live calls and the Batch API. */
export function buildExplainRequest(
  kb: LegalKnowledgeBase,
  question: ExamQuestion,
  model = DEFAULT_MODEL,
): { params: Anthropic.MessageCreateParamsNonStreaming; context: ContextChunk[] } {
  const context = buildContext(kb, question)
  return {
    context,
    params: {
      model,
      max_tokens: 8000,
      system: [{ type: 'text', text: EXPLAIN_SYSTEM, cache_control: { type: 'ephemeral' } }],
      messages: [
        {
          role: 'user',
          content: questionContent(
            question,
            `${renderQuestion(question)}\n\nFragmenty przepisów:\n${renderContext(context)}`,
          ),
        },
      ],
      output_config: { format: { type: 'json_schema', schema: EXPLANATION_SCHEMA } },
    },
  }
}

/** Extract the JSON text from a Messages API response. Throws on refusals and truncation. */
export function responseJson(message: Pick<Anthropic.Message, 'content' | 'stop_reason'>): unknown {
  if (message.stop_reason === 'refusal') throw new Error('Model declined the request')
  if (message.stop_reason === 'max_tokens') throw new Error('Response truncated (max_tokens)')
  const text = message.content.find((b): b is Anthropic.TextBlock => b.type === 'text')?.text
  if (!text) throw new Error('Response has no text block')
  return JSON.parse(text)
}

/**
 * Turn the model output into an Explanation and run the checks that decide whether it can be
 * shown without review: citations must point at provided provisions and be verbatim, the model
 * must agree with the answer key, and it must be confident. A legal basis ("law") also needs at
 * least one verified citation; a "general" explanation does not.
 */
export function validateExplanation(
  question: ExamQuestion,
  context: ContextChunk[],
  output: unknown,
  model: string,
  now: () => Date = () => new Date(),
): Explanation {
  const raw: RawExplanation = RawExplanation.parse(output)
  const flags: string[] = []

  const citations: Citation[] = []
  for (const c of raw.citations) {
    const source = context.find((x) => x.ref === c.ref)
    if (!source) {
      flags.push(`Cytat odwołuje się do nieistniejącego fragmentu ${c.ref}`)
      continue
    }
    if (quoteSimilarity(c.quote, source.chunk.text) < QUOTE_MATCH) {
      flags.push(`Cytat z ${source.chunk.citation} nie jest dosłowny`)
      continue
    }
    citations.push({
      citation: source.chunk.citation,
      quote: c.quote,
      legalStateDate: source.legalStateDate,
      pendingAmendments: source.pendingAmendments,
    })
  }

  const modelCorrect = raw.options
    .filter((o) => o.isCorrect)
    .map((o) => o.key)
    .sort()
  const keyCorrect = [...question.correctAnswers].sort()
  if (modelCorrect.join(',') !== keyCorrect.join(',')) {
    flags.push(
      `Model wskazuje ${modelCorrect.join(', ') || 'brak'}, klucz: ${keyCorrect.join(', ')}`,
    )
  }
  if (!raw.keyMatchesLaw) flags.push(`Klucz może być niezgodny z przepisami: ${raw.note}`)
  if (raw.confidence === 'low') flags.push(`Niska pewność: ${raw.note}`)
  // Topics outside the law have no provisions to quote; the other checks still apply.
  if (raw.basis === 'law' && citations.length === 0)
    flags.push('Brak zweryfikowanego cytatu z przepisów')

  return {
    questionId: question.id,
    summary: raw.summary,
    options: raw.options,
    citations,
    basis: raw.basis,
    status: flags.length === 0 ? 'verified' : 'flagged',
    flags,
    model,
    generatedAt: now().toISOString(),
  }
}

/** Minimal client surface, so tests can inject a fake. */
export interface MessagesClient {
  messages: {
    create(params: Anthropic.MessageCreateParamsNonStreaming): PromiseLike<Anthropic.Message>
  }
}

export async function explainQuestion(
  client: MessagesClient,
  kb: LegalKnowledgeBase,
  question: ExamQuestion,
  model = DEFAULT_MODEL,
): Promise<Explanation> {
  const { params, context } = buildExplainRequest(kb, question, model)
  const message = await client.messages.create(params)
  return validateExplanation(question, context, responseJson(message), model)
}
