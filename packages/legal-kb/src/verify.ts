import type { LegalSearchIndex } from './search.js'
import type { LegalChunk, LegalSource } from './types.js'

/**
 * Verify quoted legal bases ("Podstawa prawna: Art. 17. 1. Ustawa prawo o ruchu drogowym /
 * Treść podstawy prawnej: …") against the current text of the act.
 *
 * The check is deterministic and cheap: it tells whether the cited unit still exists and
 * whether its wording (and the numbers in it) still match. A changed basis does not prove
 * the question's answer is wrong; it marks the question for human or LLM review.
 */

export interface CitationClaim {
  id: string
  /** Raw legal-basis text as stored with the question */
  basis: string
}

export interface ParsedBasis {
  actHint: string
  kind: 'unit' | 'annex'
  number: string
  paragraph?: string
  quote?: string
}

export type VerificationStatus =
  | 'match'
  | 'minor-diff'
  | 'changed'
  | 'wrong-citation'
  | 'unit-not-found'
  | 'unsupported-act'
  | 'unparsed'

export interface CitationVerdict {
  id: string
  status: VerificationStatus
  parsed?: ParsedBasis
  sourceId?: string
  /** Citation of the current unit, when found */
  citation?: string
  /** Share of the quote's word trigrams present in the current text (0–1) */
  similarity?: number
  /** Numbers that appear in the quote but nowhere in the current unit, e.g. ["3"] for "3 lat" → "2 lat" */
  numbersOnlyInQuote: string[]
  /** For "wrong-citation": the unit whose current text matches the quote */
  suggestedCitation?: string
  suggestedSimilarity?: number
  currentText?: string
}

/** Structural label: "Art. 23. 2.", "art. 9. 1.", "§ 5." or "§ 12 ust. 1". */
const UNIT_LABEL = /(?:[Aa]rt\.|§)\s*(\d+[a-z]*)(?:\.(?:\s*\d+[a-z]*\.)?|\s+ust\.\s*\d+[a-z]*)/g

const SIMILARITY_MATCH = 0.9
const SIMILARITY_MINOR = 0.6
/** Minimum similarity for pointing at the closest current provision. */
const SUGGESTION_MIN = 0.5

/**
 * Resolve a free-text act name ("Ustawa prawo o ruchu drogowym") to a source id using each
 * source's aliases. When several match, the longest match wins (the most specific name).
 */
export function resolveSourceId(actHint: string, sources: LegalSource[]): string | undefined {
  let best: { id: string; length: number } | undefined
  for (const source of sources) {
    for (const alias of source.aliases ?? []) {
      const match = alias.exec(actHint)
      if (match && (!best || match[0].length > best.length))
        best = { id: source.id, length: match[0].length }
    }
  }
  return best?.id
}

/**
 * Split a legal-basis field into its blocks. One field often holds several bases, one per
 * answer option, with the answer text in between:
 *   "b) …;\nPodstawa prawna : Art. 19. 1. Ustawa …\nTreść podstawy prawnej : …\nc) …\nPodstawa prawna : …"
 */
export function parseBases(raw: string): ParsedBasis[] {
  const blocks = raw.split(/Podstawa prawna\s*:\s*/i).slice(1)
  return blocks.map(parseBlock).filter((b): b is ParsedBasis => b !== undefined)
}

/** First basis in a field; kept for callers that expect a single citation. */
export function parseBasis(raw: string): ParsedBasis | undefined {
  return parseBases(raw)[0]
}

const ANSWER_LINE = /^\s*[a-f]\s?\)\s/

function parseBlock(block: string): ParsedBasis | undefined {
  const head = (block.split('\n')[0] ?? '').trim()
  if (head === '') return undefined

  const quoteMatch = /Treść podstawy prawnej\s*:\s*([\s\S]*)$/i.exec(block)
  const quote = quoteMatch?.[1] ? cleanQuote(quoteMatch[1]) : undefined

  const annex = /Załącznik\s+(?:nr\.?|Nr\.?)\s*(\d+)/i.exec(head)
  if (annex?.[1]) {
    return { actHint: head, kind: 'annex', number: annex[1], ...(quote && { quote }) }
  }

  // "Art. 17. 1. Ustawa …" or "ustawa …, art. 8 ust. 1 pkt 3"
  // Also a code's "Art. 22. § 1." / "art. 22 § 1".
  const unit =
    /(?:Art\.|art\.|§)\s*(\d+[a-z]*)\.?(?:\s+(\d+[a-z]*)\.|\s+ust\.\s*(\d+[a-z]*)|\s+§\s*(\d+[a-z]*))?/.exec(
      head,
    )
  if (!unit?.[1]) return undefined
  const paragraph = unit[2] ?? unit[3] ?? unit[4]
  // The act name may come before or after the unit, so the whole head serves as the hint.
  const actHint = `${head.slice(0, unit.index)} ${head.slice((unit.index ?? 0) + unit[0].length)}`
    .replace(/\s+/g, ' ')
    .replace(/^[\s.;,]+|[\s.;,]+$/g, '')
  return {
    actHint,
    kind: 'unit',
    number: unit[1],
    ...(paragraph !== undefined && { paragraph }),
    ...(quote && { quote }),
  }
}

/** Cut the quote at a comment and drop answer-option lines that trail it. */
function cleanQuote(text: string): string | undefined {
  // Typos like "KOMETARZ" or "KOEMNTARZ" occur in real data.
  const lines = text.split(/\n?\s*k[a-z]{4,7}rz\s*:/i)[0]?.split('\n') ?? []
  while (
    lines.length > 0 &&
    (ANSWER_LINE.test(lines.at(-1) ?? '') || (lines.at(-1) ?? '').trim() === '')
  ) {
    lines.pop()
  }
  const quote = lines.join('\n').trim()
  return quote === '' || /^brak$/i.test(quote) ? undefined : quote
}

/** Verify every basis in a claim. Ids get a "#n" suffix when a field holds several bases. */
export function verifyCitations(
  index: LegalSearchIndex,
  sources: LegalSource[],
  claim: CitationClaim,
): CitationVerdict[] {
  const bases = parseBases(claim.basis)
  if (bases.length === 0) return [{ id: claim.id, status: 'unparsed', numbersOnlyInQuote: [] }]
  return bases.map((parsed, i) =>
    verifyParsed(index, sources, bases.length > 1 ? `${claim.id}#${i + 1}` : claim.id, parsed),
  )
}

/** Verify the first basis of a claim. */
export function verifyCitation(
  index: LegalSearchIndex,
  sources: LegalSource[],
  claim: CitationClaim,
): CitationVerdict {
  const parsed = parseBasis(claim.basis)
  if (!parsed) return { id: claim.id, status: 'unparsed', numbersOnlyInQuote: [] }
  return verifyParsed(index, sources, claim.id, parsed)
}

function verifyParsed(
  index: LegalSearchIndex,
  sources: LegalSource[],
  id: string,
  parsed: ParsedBasis,
): CitationVerdict {
  const base = { id, numbersOnlyInQuote: [] as string[] }
  const sourceId = resolveSourceId(parsed.actHint, sources)
  if (!sourceId) return { ...base, status: 'unsupported-act', parsed }

  // Question authors sometimes write "Art." for a regulation's "§", so match by number only.
  const unitOf = (number: string) =>
    index
      .getUnit(sourceId, number)
      .filter((c) => (parsed.kind === 'annex' ? c.kind === 'annex' : c.kind !== 'annex'))
  const unitChunks = unitOf(parsed.number)
  if (unitChunks.length === 0) return { ...base, status: 'unit-not-found', parsed, sourceId }

  const scoped = pickParagraph(unitChunks, parsed.paragraph)
  const currentText = scoped.map((c) => c.text).join('\n')
  const citation = scoped[0]?.citation
  if (!parsed.quote) {
    return {
      ...base,
      status: 'match',
      parsed,
      sourceId,
      ...(citation && { citation }),
      currentText,
    }
  }

  // Reference text: the whole cited unit (quotes may span ustępy) plus any other units the
  // quote itself labels, e.g. "Art. 22. 6. … Art. 23. 2. …".
  const unitKind = sources.find((s) => s.id === sourceId)?.unit ?? 'art'
  const otherUnits =
    parsed.kind === 'annex'
      ? []
      : quotedUnitNumbers(parsed.quote, unitKind).filter((n) => n !== parsed.number)
  const reference = [...unitChunks, ...otherUnits.flatMap(unitOf)].map((c) => c.text).join('\n')
  const similarity = quoteSimilarity(parsed.quote, reference)
  // The cited unit's own number often appears in loosely written labels ("Art 33.", "Art. 6 1.").
  const ownLabels = [parsed.number, parsed.paragraph].filter((n): n is string => n !== undefined)
  const numbersOnlyInQuote = missingNumbers(parsed.quote, reference, ownLabels)
  const status: VerificationStatus =
    similarity >= SIMILARITY_MATCH && numbersOnlyInQuote.length === 0
      ? 'match'
      : similarity >= SIMILARITY_MINOR
        ? 'minor-diff'
        : 'changed'

  const verdict: CitationVerdict = {
    ...base,
    status,
    parsed,
    sourceId,
    ...(citation && { citation }),
    similarity,
    numbersOnlyInQuote,
    currentText,
  }
  if (status !== 'changed') return verdict

  // The wording may be current but cited under the wrong act or unit (or renumbered):
  // look for it elsewhere and report the closest current provision.
  const elsewhere = locateQuote(index, parsed.quote)
  const helpful =
    elsewhere !== undefined &&
    elsewhere.citation !== citation &&
    elsewhere.similarity >= SUGGESTION_MIN &&
    elsewhere.similarity >= similarity
  if (!helpful) return verdict
  return {
    ...verdict,
    ...(elsewhere.similarity >= SIMILARITY_MATCH && { status: 'wrong-citation' as const }),
    suggestedCitation: elsewhere.citation,
    suggestedSimilarity: elsewhere.similarity,
  }
}

/**
 * Find the provision (across all acts) whose current text best contains the quote.
 * Both single ustępy and whole units are scored, so a renumbered ustęp is pinpointed
 * while a quote spanning several ustępy still matches its unit.
 */
export function locateQuote(
  index: LegalSearchIndex,
  quote: string,
): { citation: string; similarity: number } | undefined {
  let best: { citation: string; similarity: number } | undefined
  const consider = (citation: string, text: string) => {
    const similarity = quoteSimilarity(quote, text)
    if (!best || similarity > best.similarity) best = { citation, similarity }
  }
  for (const hit of index.search(quote, { limit: 10 })) {
    const { sourceId, number, kind, citation } = hit.chunk
    consider(citation, hit.chunk.text)
    const unit = index.getUnit(sourceId, number, kind)
    if (unit.length > 1) {
      const unitCitation = kind === 'annex' ? citation : citation.replace(/ (?:ust\.|§) \S+/, '')
      consider(unitCitation, unit.map((c) => c.text).join('\n'))
    }
  }
  return best
}

/**
 * Top-level unit labels written inside a quote: "Art. 23. 2." -> "23". Only the act's own
 * unit kind counts, so a code's "§ 1" inside an article is not mistaken for another unit.
 */
function quotedUnitNumbers(quote: string, unit: 'art' | 'par'): string[] {
  const label = unit === 'art' ? /[Aa]rt\.\s*(\d+[a-z]*)\./g : /§\s*(\d+[a-z]*)\./g
  return [...new Set([...quote.matchAll(label)].map((m) => m[1] ?? ''))].filter(Boolean)
}

function pickParagraph(chunks: LegalChunk[], paragraph: string | undefined): LegalChunk[] {
  if (!paragraph) return chunks
  const matching = chunks.filter((c) => c.paragraph === paragraph)
  return matching.length > 0 ? matching : chunks
}

/** Strip the unit label the quote starts with, ellipsis markers and punctuation. */
export function normalizeLegalText(text: string): string {
  return text
    .replace(UNIT_LABEL, ' ')
    .toLowerCase()
    .replace(/[-‐‑–—]\s*\n\s*/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function trigrams(words: string[]): string[] {
  const grams: string[] = []
  for (let i = 0; i + 2 < words.length; i++)
    grams.push(`${words[i]} ${words[i + 1]} ${words[i + 2]}`)
  return grams
}

/**
 * Share of the quote's word trigrams found in the current text. Quotes often skip parts
 * with "(…)", so each fragment is scored separately and weighted by length.
 */
export function quoteSimilarity(quote: string, current: string): number {
  const currentGrams = new Set(trigrams(normalizeLegalText(current).split(' ')))
  const fragments = quote
    .split(/\(\s*(?:…|\.\.\.)\s*\)|\[\s*(?:…|\.\.\.)\s*\]/)
    .map((f) => normalizeLegalText(f).split(' ').filter(Boolean))
    .filter((words) => words.length >= 4)
  let found = 0
  let total = 0
  for (const words of fragments) {
    const grams = trigrams(words)
    total += grams.length
    found += grams.filter((g) => currentGrams.has(g)).length
  }
  return total === 0 ? 1 : found / total
}

/** Numbers in the quote (outside its leading unit label) that the current text no longer contains. */
export function missingNumbers(quote: string, current: string, ignore: string[] = []): string[] {
  // Ignore numbers that are structure or bibliography, not content: ustęp/point labels at
  // line starts and Dziennik Ustaw references, which are updated with every consolidation.
  const withoutLabels = (text: string) =>
    text
      .replace(/\(?Dz\.\s*U\.[^)]*\)?/g, ' ')
      .replace(UNIT_LABEL, '\n')
      .replace(/(^|\n|\(\s*(?:…|\.\.\.)\s*\))\s*\d+[a-z]*\s?[.)]\s/g, '$1')
  const numbersIn = (text: string) =>
    new Set(normalizeLegalText(withoutLabels(text)).match(/\b\d+\b/g) ?? [])
  const currentNumbers = numbersIn(current)
  return [...numbersIn(quote)].filter((n) => !currentNumbers.has(n) && !ignore.includes(n))
}
