import type { LegalChunk, SearchHit } from './types.js'

const STOPWORDS = new Set(
  (
    'a aby ale albo ani bez by być co czy dla do i ich innych jak jako jest jego jej jeżeli już ' +
    'lub ma może na nie niż o od oraz po pod przez przy się są tak też to tym w we z za ze że ' +
    'który która które którego której których którym jaki jaka jakie ile czym kiedy gdzie'
  ).split(' '),
)

/**
 * Polish has rich inflection. A cheap, dependency-free stemmer: drop one trailing vowel
 * ("prawa"/"prawo" -> "praw") and keep a 6-character prefix ("instruktorem" -> "instru").
 */
const STEM_LENGTH = 6

export function stem(token: string): string {
  const base = token.length >= 4 && /[aeiouyąęó]$/.test(token) ? token.slice(0, -1) : token
  return base.length > STEM_LENGTH ? base.slice(0, STEM_LENGTH) : base
}

export function tokenize(text: string): string[] {
  return (
    text
      .toLowerCase()
      .normalize('NFC')
      .match(/[\p{L}\p{N}]+(?:\+[\p{L}\p{N}]+)*/gu) ?? []
  )
    .filter((token) => !STOPWORDS.has(token))
    .map(stem)
}

interface IndexedChunk {
  chunk: LegalChunk
  termFreq: Map<string, number>
  length: number
}

export interface SearchOptions {
  limit?: number
  sourceIds?: string[]
  /** Restrict to chunks of this article/paragraph number. */
  number?: string
}

function matchesFilter(
  chunk: LegalChunk,
  sourceIds: string[] | undefined,
  number: string | undefined,
): boolean {
  if (sourceIds && !sourceIds.includes(chunk.sourceId)) return false
  if (number !== undefined && chunk.number !== number) return false
  return true
}

/** In-memory Okapi BM25 over legal chunks. Rebuilt on load; ~1k chunks index in milliseconds. */
export class LegalSearchIndex {
  private readonly docs: IndexedChunk[]
  private readonly docFreq = new Map<string, number>()
  private readonly avgLength: number

  constructor(
    chunks: LegalChunk[],
    private readonly k1 = 1.2,
    private readonly b = 0.75,
  ) {
    this.docs = chunks.map((chunk) => {
      // Chapter titles carry topic words ("Instruktorzy i wykładowcy") that ustępy often omit.
      const tokens = tokenize(`${chunk.chapter ?? ''} ${chunk.text}`)
      const termFreq = new Map<string, number>()
      for (const token of tokens) termFreq.set(token, (termFreq.get(token) ?? 0) + 1)
      for (const term of termFreq.keys()) this.docFreq.set(term, (this.docFreq.get(term) ?? 0) + 1)
      return { chunk, termFreq, length: tokens.length }
    })
    const total = this.docs.reduce((sum, doc) => sum + doc.length, 0)
    this.avgLength = this.docs.length > 0 ? total / this.docs.length : 0
  }

  search(query: string, options: SearchOptions = {}): SearchHit[] {
    const { limit = 5, sourceIds, number } = options
    const terms = [...new Set(tokenize(query))]
    if (terms.length === 0) return []

    const n = this.docs.length
    const hits: SearchHit[] = []
    for (const doc of this.docs) {
      if (!matchesFilter(doc.chunk, sourceIds, number)) continue
      let score = 0
      for (const term of terms) {
        const tf = doc.termFreq.get(term)
        if (!tf) continue
        const df = this.docFreq.get(term) ?? 0
        const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5))
        score +=
          (idf * tf * (this.k1 + 1)) /
          (tf + this.k1 * (1 - this.b + (this.b * doc.length) / this.avgLength))
      }
      if (score > 0) hits.push({ chunk: doc.chunk, score })
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, limit)
  }

  /** All chunks of one article / paragraph / annex, in document order. */
  getUnit(sourceId: string, number: string, kind?: LegalChunk['kind']): LegalChunk[] {
    return this.docs
      .map((doc) => doc.chunk)
      .filter(
        (c) =>
          c.sourceId === sourceId && c.number === number && (kind === undefined || c.kind === kind),
      )
  }

  get size(): number {
    return this.docs.length
  }
}
