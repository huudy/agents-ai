import { parseAct } from './parse.js'
import type { ActIndex, LegalChunk, LegalSource } from './types.js'

/**
 * Amendments merged into an act that has no unified text (regulations).
 *
 * Each change is written by hand (or proposed by a model) and checked against the amending act on
 * every sync: new wording must appear verbatim in the amending act, and the passage it replaces
 * must appear exactly once in the provision. A change that no longer fits fails the sync loudly.
 */
export interface AmendmentFile {
  schemaVersion: 1
  sourceId: string
  /** The text the changes were written against; a new consolidated text makes them obsolete. */
  baseTextEli: string
  amendments: AppliedAmendment[]
}

export interface AppliedAmendment {
  eli: string
  entryIntoForce: string
  /** Set when the act does not change this text (e.g. it amends another amending act). */
  noTextChange?: string
  changes: AmendmentChange[]
}

export type AmendmentChange =
  /** Replace a passage of a provision: "pkt 3 otrzymuje brzmienie", "wyrazy „X” zastępuje się wyrazami „Y”". */
  | { op: 'edit'; chunk: string; find: string; replace: string }
  /** Replace the whole text of a provision: "§ 9 ust. 2 otrzymuje brzmienie". */
  | { op: 'set'; chunk: string; text: string }
  /** Insert wording right after a passage inside a provision: "po pkt 3 dodaje się pkt 3a". */
  | { op: 'insert'; chunk: string; after: string; text: string }
  /** Add wording at the end of a provision: "dodaje się pkt 5 w brzmieniu". */
  | { op: 'append'; chunk: string; text: string }
  /** Insert a new provision after an existing one: "po ust. 2 dodaje się ust. 2a". */
  | { op: 'add'; after: string; unit: NewUnit }
  /** A repealed provision: "uchyla się § 5". */
  | { op: 'remove'; chunk: string }
  /** "Załącznik nr N otrzymuje brzmienie określone w załączniku nr M do niniejszego rozporządzenia". */
  | { op: 'replaceAnnex'; annex: string; from: string }

export interface NewUnit {
  kind: 'par'
  number: string
  paragraph?: string
  text: string
}

/** Removal markers the law uses in place of a repealed passage; they need no source quote. */
const REPEALED = /^\((?:uchylony|uchylona|uchylone)\)$/

/** Compare legal text regardless of line breaks, PDF hyphenation and quote styles. */
export function normalizeLegal(text: string): string {
  return text
    .replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, '$1$2')
    .replace(/[„”"ˮ]/g, '"')
    .replace(/[–‒—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
}

/** A pattern matching `text` in a provision whatever its line breaks, quote and dash styles. */
function flexiblePattern(text: string): RegExp {
  const escaped = normalizeLegal(text)
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/"/g, '[„”"ˮ]')
    .replace(/-/g, '[-–‒—]')
    .replace(/ /g, '\\s+')
  return new RegExp(escaped, 'g')
}

/** "kropkę zastępuje się średnikiem": the same words, only the punctuation differs. */
function punctuationOnly(before: string, after: string): boolean {
  const strip = (t: string) => normalizeLegal(t).replace(/[.,;:]/g, '')
  return before !== after && strip(before) === strip(after)
}

export interface AmendmentSources {
  /** Text of each amending act after cleanPdfText, by ELI */
  texts: Map<string, string>
}

/**
 * Apply the amendments to a freshly parsed index. Returns a new index: changed chunks carry
 * `amendedBy`, applied acts leave `pendingAmendments`, and the legal-state date moves to the
 * latest applied act. Throws when a change does not verify.
 */
export function applyAmendments(
  index: ActIndex,
  file: AmendmentFile,
  sources: AmendmentSources,
  source: LegalSource,
): ActIndex {
  const chunks = index.chunks.map((c) => ({ ...c }))
  const errors: string[] = []

  for (const amendment of file.amendments) {
    if (amendment.noTextChange) continue
    const raw = sources.texts.get(amendment.eli)
    if (raw === undefined) {
      errors.push(`${amendment.eli}: amending act text not available`)
      continue
    }
    const amendingText = normalizeLegal(raw)
    for (const [i, change] of amendment.changes.entries()) {
      const where = `${amendment.eli} change ${i + 1} (${change.op})`
      const error = applyChange(
        { chunks, eli: amendment.eli, amendingText, amendingRaw: raw, source },
        change,
      )
      if (error) errors.push(`${where}: ${error}`)
    }
  }
  if (errors.length > 0) {
    throw new Error(`Amendments for ${file.sourceId} do not apply:\n- ${errors.join('\n- ')}`)
  }

  const applied = new Set(file.amendments.map((a) => a.eli))
  const latest = file.amendments
    .map((a) => a.entryIntoForce)
    .sort()
    .at(-1)
  return {
    ...index,
    act: {
      ...index.act,
      legalStateDate:
        latest && latest > index.act.legalStateDate ? latest : index.act.legalStateDate,
      appliedAmendments: file.amendments.map((a) => a.eli),
    },
    pendingAmendments: index.pendingAmendments.filter((a) => !applied.has(a.eli)),
    chunks,
  }
}

/** What every change handler needs: the chunks being edited and the amending act. */
interface ChangeContext {
  chunks: LegalChunk[]
  eli: string
  /** normalizeLegal() of the amending act */
  amendingText: string
  /** The amending act as cleaned text, for parsing its annexes */
  amendingRaw: string
  source: LegalSource
}

function quotedIn(ctx: ChangeContext, text: string): boolean {
  return REPEALED.test(text.trim()) || ctx.amendingText.includes(normalizeLegal(text))
}

function markAmended(ctx: ChangeContext, chunk: LegalChunk): void {
  chunk.amendedBy = [...new Set([...(chunk.amendedBy ?? []), ctx.eli])]
}

function chunkAt(ctx: ChangeContext, id: string): number {
  return ctx.chunks.findIndex((c) => c.id === id)
}

function applyEdit(ctx: ChangeContext, change: { chunk: string; find: string; replace: string }) {
  const pattern = flexiblePattern(change.find)
  const chunk = locate(ctx.chunks, change.chunk, pattern)
  if (typeof chunk === 'string') return `"${change.find.slice(0, 60)}" ${chunk}`
  const verified =
    change.replace === '' ||
    quotedIn(ctx, change.replace) ||
    punctuationOnly(change.find, change.replace)
  if (!verified) return `new wording "${change.replace.slice(0, 60)}" is not in the amending act`
  chunk.text = chunk.text
    .replace(pattern, () => change.replace)
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
  markAmended(ctx, chunk)
  return undefined
}

function applyInsert(ctx: ChangeContext, change: { chunk: string; after: string; text: string }) {
  const pattern = flexiblePattern(change.after)
  const chunk = locate(ctx.chunks, change.chunk, pattern)
  if (typeof chunk === 'string') return `"${change.after.slice(0, 60)}" ${chunk}`
  if (!quotedIn(ctx, change.text))
    return `inserted wording in ${change.chunk} is not in the amending act`
  chunk.text = chunk.text.replace(pattern, (m) => `${m}\n${change.text.trim()}`)
  markAmended(ctx, chunk)
  return undefined
}

function applyText(ctx: ChangeContext, change: { chunk: string; text: string }, append: boolean) {
  const chunk = ctx.chunks[chunkAt(ctx, change.chunk)]
  if (!chunk) return `unknown chunk ${change.chunk}`
  if (!quotedIn(ctx, change.text))
    return `new wording of ${change.chunk} is not in the amending act`
  chunk.text = append ? `${chunk.text}\n${change.text.trim()}` : change.text.trim()
  markAmended(ctx, chunk)
  return undefined
}

function applyAdd(ctx: ChangeContext, change: { after: string; unit: NewUnit }) {
  const at = chunkAt(ctx, change.after)
  if (at < 0) return `unknown chunk ${change.after}`
  if (!quotedIn(ctx, change.unit.text))
    return `new provision ${change.unit.number} is not in the amending act`
  const unit = buildUnit(change.unit, ctx.source)
  if (chunkAt(ctx, unit.id) >= 0) return `chunk ${unit.id} already exists`
  unit.amendedBy = [ctx.eli]
  ctx.chunks.splice(at + 1, 0, unit)
  return undefined
}

function applyRemove(ctx: ChangeContext, change: { chunk: string }) {
  const at = chunkAt(ctx, change.chunk)
  if (at < 0) return `unknown chunk ${change.chunk}`
  ctx.chunks.splice(at, 1)
  return undefined
}

function applyReplaceAnnex(ctx: ChangeContext, change: { annex: string; from: string }) {
  const isAnnex = (c: LegalChunk) => c.kind === 'annex' && c.number === change.annex
  const first = ctx.chunks.findIndex(isAnnex)
  const base = ctx.chunks[first]
  if (!base) return `annex ${change.annex} not in the indexed text`
  const replacement = annexChunks(
    ctx.amendingRaw,
    change.from,
    change.annex,
    base.citation,
    ctx.source,
  )
  if (replacement.length === 0) return `annex ${change.from} not found in the amending act`
  for (const c of replacement) c.amendedBy = [ctx.eli]
  ctx.chunks.splice(first, ctx.chunks.filter(isAnnex).length, ...replacement)
  return undefined
}

function applyChange(ctx: ChangeContext, change: AmendmentChange): string | undefined {
  switch (change.op) {
    case 'edit':
      return applyEdit(ctx, change)
    case 'set':
      return applyText(ctx, change, false)
    case 'insert':
      return applyInsert(ctx, change)
    case 'append':
      return applyText(ctx, change, true)
    case 'add':
      return applyAdd(ctx, change)
    case 'remove':
      return applyRemove(ctx, change)
    case 'replaceAnnex':
      return applyReplaceAnnex(ctx, change)
  }
}

/**
 * The chunk holding exactly one match of `pattern`: the named chunk, or else another part of the same
 * provision or annex. Parts move when the parser splits a long unit differently, the wording does not.
 */
function locate(chunks: LegalChunk[], id: string, pattern: RegExp): LegalChunk | string {
  const named = chunks.find((c) => c.id === id)
  if (!named) return `has no chunk ${id}`
  const count = (c: LegalChunk) => c.text.match(pattern)?.length ?? 0
  if (count(named) === 1) return named
  const siblings = chunks.filter(
    (c) => c.kind === named.kind && c.number === named.number && c.paragraph === named.paragraph,
  )
  const hits = siblings.reduce((sum, c) => sum + count(c), 0)
  if (hits !== 1) return `found ${hits}× in ${id} and its other parts`
  return siblings.find((c) => count(c) === 1) as LegalChunk
}

function buildUnit(unit: NewUnit, source: LegalSource): LegalChunk {
  const sign = source.unit === 'par' ? '§' : 'art.'
  const label = `${sign} ${unit.number}${unit.paragraph ? ` ust. ${unit.paragraph}` : ''}`
  return {
    id: `${source.id}-par-${unit.number}${unit.paragraph ? `-ust${unit.paragraph}` : ''}`,
    sourceId: source.id,
    kind: unit.kind,
    number: unit.number,
    ...(unit.paragraph ? { paragraph: unit.paragraph } : {}),
    text: unit.text.trim(),
    citation: `${label} ${source.citeName}`,
  }
}

/** The annex `from` of an amending act, renumbered as annex `to` of the amended act. */
function annexChunks(
  text: string,
  from: string,
  to: string,
  citation: string,
  source: LegalSource,
): LegalChunk[] {
  const parsed = parseAct(text, { ...source, unit: 'par' })
  const annex = parsed.filter((c) => c.kind === 'annex' && c.number === from)
  return annex.map((c, i) => ({
    ...c,
    // Part ids, so a split annex never repeats an id.
    id: annex.length > 1 ? `${source.id}-annex-${to}-p${i + 1}` : `${source.id}-annex-${to}`,
    number: to,
    ...(annex.length > 1 ? { part: i + 1 } : {}),
    // The heading names the amending act's annex number; the provision is annex `to` of this act.
    text: c.text.replace(new RegExp(`^Załącznik nr ${from}\\b`), `Załącznik nr ${to}`),
    citation,
  }))
}
