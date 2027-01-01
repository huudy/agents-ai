import {
  type LegalChunk,
  type LegalKnowledgeBase,
  parseBases,
  resolveSourceId,
  tokenize,
} from '@agents/legal-kb'
import type Anthropic from '@anthropic-ai/sdk'

export const IMAGE_MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const
export type ImageMediaType = (typeof IMAGE_MEDIA_TYPES)[number]

/** The picture that is part of a question: inline base64 (no data: prefix) or a public URL. */
export type QuestionImage = { mediaType: ImageMediaType; data: string } | { url: string }

/** An exam question as stored by the client app (e.g. a Firestore document). */
export interface ExamQuestion {
  /** Stable id of the question in the client's database */
  id: string
  text: string
  /** Answer options keyed by letter: { a: "…", b: "…" } */
  answers: Record<string, string>
  /** Letters of the correct answers according to the answer key */
  correctAnswers: string[]
  /** Optional legal basis written by the question author ("Podstawa prawna: Art. 33. 1. …") */
  legalBasis?: string
  /** Picture shown with the question (road situation, sign, vehicle part…) */
  image?: QuestionImage
}

/** A provision shown to the model, referenced as [C1], [C2]… */
export interface ContextChunk {
  ref: string
  chunk: LegalChunk
  legalStateDate: string
  pendingAmendments: number
}

const DEFAULT_LIMIT = 6

/** "18) pieszy – osobę…": the term defined by one point of a definitions article. */
const DEFINED_TERM = /^\s*\d+[a-z]*\)\s*([^–\n]{2,80}?)\s+–/gm

interface Definitions {
  chunk: LegalChunk
  terms: string[][]
}

/** Terms found in more provisions than this share ("pojazd", "kierowca") rarely decide a question. */
const MAX_TERM_SHARE = 0.1

const definitionCache = new WeakMap<LegalKnowledgeBase, Definitions[]>()

/** Art. 2 of each statute, with the tokenized, specific terms each of its chunks defines. */
function definitionChunks(kb: LegalKnowledgeBase): Definitions[] {
  const cached = definitionCache.get(kb)
  if (cached) return cached
  const provisions = kb.acts.flatMap((a) => a.chunks).map((c) => new Set(tokenize(c.text)))
  const specific = (term: string[]) =>
    term.length > 0 &&
    provisions.filter((words) => term.every((w) => words.has(w))).length <=
      provisions.length * MAX_TERM_SHARE
  const defs = kb.sources
    .filter((s) => s.unit === 'art')
    .flatMap((s) => kb.index.getUnit(s.id, '2', 'art'))
    .map((chunk) => ({
      chunk,
      terms: [...chunk.text.matchAll(DEFINED_TERM)]
        .map((m) => tokenize(m[1] ?? ''))
        .filter(specific),
    }))
  definitionCache.set(kb, defs)
  return defs
}

/**
 * Art. 2 chunks are long lists of definitions, so search ranks them low even when the question
 * turns on a defined term. Pick the chunk defining the most specific terms the question uses.
 */
function bestDefinition(kb: LegalKnowledgeBase, query: string): LegalChunk | undefined {
  const words = new Set(tokenize(query))
  let best: { chunk: LegalChunk; score: number } | undefined
  for (const { chunk, terms } of definitionChunks(kb)) {
    const score = terms
      .filter((t) => t.every((w) => words.has(w)))
      .reduce((sum, t) => sum + t.length, 0)
    if (score > 0 && (!best || score > best.score)) best = { chunk, score }
  }
  return best?.chunk
}

/**
 * Pick the provisions the model may rely on:
 * 1. units cited in the question's own legal basis (if the act is indexed),
 * 2. the art. 2 chunk defining terms the question uses, if any,
 * 3. then the best search hits for the question and its correct answers.
 */
export function buildContext(
  kb: LegalKnowledgeBase,
  question: ExamQuestion,
  extraQuery = '',
  limit = DEFAULT_LIMIT,
): ContextChunk[] {
  const picked: LegalChunk[] = []
  const add = (chunk: LegalChunk) => {
    if (picked.length < limit && !picked.some((c) => c.id === chunk.id)) picked.push(chunk)
  }

  for (const basis of question.legalBasis ? parseBases(question.legalBasis) : []) {
    const sourceId = resolveSourceId(basis.actHint, kb.sources)
    if (!sourceId) continue
    const unit = kb.index
      .getUnit(sourceId, basis.number)
      .filter((c) => (basis.kind === 'annex' ? c.kind === 'annex' : c.kind !== 'annex'))
    const scoped = basis.paragraph ? unit.filter((c) => c.paragraph === basis.paragraph) : unit
    for (const chunk of (scoped.length > 0 ? scoped : unit).slice(0, 2)) add(chunk)
  }

  const correctText = question.correctAnswers.map((k) => question.answers[k] ?? '').join(' ')
  const query = `${question.text} ${correctText} ${extraQuery}`

  const definition = bestDefinition(kb, `${question.text} ${correctText}`)
  if (definition) add(definition)
  for (const hit of kb.index.search(query, { limit: limit * 2 })) add(hit.chunk)

  return picked.map((chunk, i) => {
    const act = kb.acts.find((a) => a.act.sourceId === chunk.sourceId)
    return {
      ref: `C${i + 1}`,
      chunk,
      legalStateDate: act?.act.legalStateDate ?? 'nieznany',
      pendingAmendments: act?.pendingAmendments.length ?? 0,
    }
  })
}

/** Render provisions for the prompt. Stable order and format keep prompts reproducible. */
export function renderContext(context: ContextChunk[]): string {
  return context
    .map(
      (c) =>
        `[${c.ref}] ${c.chunk.citation} (stan prawny ${c.legalStateDate})\n${c.chunk.text.trim()}`,
    )
    .join('\n\n')
}

export function renderQuestion(question: ExamQuestion): string {
  const answers = Object.entries(question.answers)
    .map(([key, text]) => `${key}) ${text}`)
    .join('\n')
  const picture = question.image ? '\nDo pytania dołączono obrazek (powyżej).' : ''
  return `Pytanie: ${question.text}\n${answers}\nKlucz odpowiedzi: ${question.correctAnswers.join(', ')}${picture}`
}

/** Image content block for the question picture. */
export function imageBlock(image: QuestionImage): Anthropic.ImageBlockParam {
  return 'url' in image
    ? { type: 'image', source: { type: 'url', url: image.url } }
    : { type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.data } }
}

/**
 * User message content for a question: the picture (if any) goes first, then the text.
 * Without a picture it stays a plain string, so text-only prompts are unchanged.
 */
export function questionContent(
  question: ExamQuestion,
  text: string,
): string | Anthropic.ContentBlockParam[] {
  if (!question.image) return text
  return [imageBlock(question.image), { type: 'text', text }]
}
