import pdfParse from 'pdf-parse'
import { type AmendmentFile, applyAmendments } from './amend.js'
import { type EliAct, type EliClient, type EliReference, eliOrder } from './eli.js'
import {
  type UnifiedHeader,
  cleanPdfText,
  currentWording,
  parseAct,
  parseLegalStateDate,
  parseUnifiedHeader,
} from './parse.js'
import type { ActIndex, LegalSource, PendingAmendment } from './types.js'

export type PdfTextExtractor = (pdf: Uint8Array) => Promise<string>

export const extractPdfText: PdfTextExtractor = async (pdf) =>
  (await pdfParse(Buffer.from(pdf))).text

const CONSOLIDATED_REF = 'Inf. o tekście jednolitym'
const AMENDING_REF = 'Akty zmieniające'
const UNIFIED_TEXT_TYPE = 'U'

/**
 * Build a fresh index for one act:
 * 1. prefer the unified text (tekst ujednolicony), which has every amendment in force merged in;
 *    otherwise pick the newest consolidated text (or the base act when there is none),
 * 2. download and parse its PDF into citable chunks,
 * 3. list amending acts whose changes the text does not reflect yet.
 */
export async function buildActIndex(
  client: EliClient,
  source: LegalSource,
  extract: PdfTextExtractor = extractPdfText,
  now: () => Date = () => new Date(),
  amendments?: AmendmentFile,
): Promise<ActIndex> {
  const base = await client.getAct(source.eli)
  const unified = await buildUnifiedIndex(client, base, source, extract, now)
  if (unified) return unified
  const index = await buildConsolidatedIndex(client, base, source, extract, now)
  if (!amendments) return index
  if (amendments.baseTextEli !== index.act.textEli) {
    console.warn(
      `${source.id}: amendment file targets ${amendments.baseTextEli}, indexed text is ${index.act.textEli}; not applied`,
    )
    return index
  }
  const texts = new Map<string, string>()
  for (const a of amendments.amendments) {
    if (!a.noTextChange) texts.set(a.eli, cleanPdfText(await extract(await client.getPdf(a.eli))))
  }
  return applyAmendments(index, amendments, { texts }, source)
}

async function buildConsolidatedIndex(
  client: EliClient,
  base: EliAct,
  source: LegalSource,
  extract: PdfTextExtractor,
  now: () => Date,
): Promise<ActIndex> {
  const consolidated = (base.references?.[CONSOLIDATED_REF] ?? [])
    .map((ref) => ref.id)
    .sort((a, b) => compareEli(a, b))
    .at(-1)
  const textEli = consolidated ?? source.eli
  const textAct = consolidated ? await client.getAct(consolidated) : base

  const cleanText = cleanPdfText(await extract(await client.getPdf(textEli)))
  const chunks = parseAct(cleanText, source)
  if (chunks.length === 0) throw new Error(`Parsed no units from ${textEli} (${source.id})`)

  // A consolidated text states its cut-off; an original text reflects the day it was announced.
  const legalStateDate =
    (consolidated && parseLegalStateDate(cleanText)) ||
    textAct.announcementDate ||
    base.announcementDate ||
    now().toISOString().slice(0, 10)

  return {
    schemaVersion: 1,
    act: {
      sourceId: source.id,
      baseEli: source.eli,
      title: base.title,
      textEli,
      textKind: consolidated ? 'consolidated' : 'original',
      legalStateDate,
      sourceUrl: client.pdfUrl(textEli),
      fetchedAt: now().toISOString(),
    },
    pendingAmendments: await pendingAmendments(
      client,
      base.references?.[AMENDING_REF] ?? [],
      legalStateDate,
    ),
    chunks,
  }
}

/**
 * Index the unified text when ELI has one (only for some statutes, e.g. PoRD and UKP).
 * Returns undefined when there is none or its header can't be read, so the caller falls back
 * to the consolidated text.
 */
async function buildUnifiedIndex(
  client: EliClient,
  base: EliAct,
  source: LegalSource,
  extract: PdfTextExtractor,
  now: () => Date,
): Promise<ActIndex | undefined> {
  const file = base.texts?.find((t) => t.type === UNIFIED_TEXT_TYPE)
  if (!file) return undefined
  const raw = await extract(await client.getTextFile(source.eli, file))
  const header = parseUnifiedHeader(raw)
  if (!header) return undefined
  const chunks = parseAct(currentWording(cleanPdfText(raw)), source)
  if (chunks.length === 0) return undefined

  const pending = await unifiedPendingAmendments(
    client,
    base.references?.[AMENDING_REF] ?? [],
    header,
  )

  return {
    schemaVersion: 1,
    act: {
      sourceId: source.id,
      baseEli: source.eli,
      title: base.title,
      textEli: source.eli,
      textKind: 'unified',
      legalStateDate: header.stateDate,
      sourceUrl: client.textFileUrl(source.eli, file),
      fetchedAt: now().toISOString(),
    },
    pendingAmendments: pending,
    chunks,
  }
}

/**
 * Amendments a unified text does not reflect: those missing from its basis, and those merged into it
 * but not in force on its date (marked as <future wording>, which the index leaves out).
 */
async function unifiedPendingAmendments(
  client: EliClient,
  refs: EliReference[],
  header: UnifiedHeader,
): Promise<PendingAmendment[]> {
  // The basis starts with the consolidated text (or the base act); older amendments are inside it.
  const [foundation] = header.basis
  const foundationDate = foundation
    ? ((await client.getAct(foundation)).announcementDate ?? header.stateDate)
    : header.stateDate
  const merged = new Set(header.basis)
  const pending: PendingAmendment[] = []
  for (const ref of refs) {
    if (ref.date !== undefined && ref.date < foundationDate) continue
    const act = await client.getAct(ref.id)
    const announced = act.announcementDate ?? null
    const inForce = act.entryIntoForce ?? ref.date ?? null
    const notMerged = !merged.has(act.ELI) && (announced === null || announced >= foundationDate)
    const notYetInForce = inForce !== null && inForce > header.stateDate
    if (!notMerged && !notYetInForce) continue
    pending.push({
      eli: act.ELI,
      title: act.title,
      announcementDate: announced,
      entryIntoForce: inForce,
      url: client.pdfUrl(act.ELI),
    })
  }
  return pending.sort((a, b) => (a.entryIntoForce ?? '').localeCompare(b.entryIntoForce ?? ''))
}

/**
 * Amending acts announced on/after the legal-state date are not reflected in the text.
 * References carry the in-force date, which is never before announcement, so it is a safe pre-filter.
 */
async function pendingAmendments(
  client: EliClient,
  refs: { id: string; date?: string }[],
  legalStateDate: string,
): Promise<PendingAmendment[]> {
  const candidates = refs.filter((ref) => ref.date === undefined || ref.date >= legalStateDate)
  const pending: PendingAmendment[] = []
  for (const ref of candidates) {
    const act = await client.getAct(ref.id)
    const announced = act.announcementDate ?? null
    if (announced !== null && announced < legalStateDate) continue
    pending.push({
      eli: act.ELI,
      title: act.title,
      announcementDate: announced,
      entryIntoForce: act.entryIntoForce ?? ref.date ?? null,
      url: client.pdfUrl(act.ELI),
    })
  }
  return pending.sort((a, b) => (a.entryIntoForce ?? '').localeCompare(b.entryIntoForce ?? ''))
}

function compareEli(a: string, b: string): number {
  const [yearA, posA] = eliOrder(a)
  const [yearB, posB] = eliOrder(b)
  return yearA - yearB || posA - posB
}

export interface IndexChange {
  sourceId: string
  kind: 'new' | 'new-text' | 'amendments' | 'reparsed' | 'unchanged'
  summary: string
}

/** Describe what changed between two index versions, for the changelog and sync PRs. */
export function diffIndex(previous: ActIndex | undefined, next: ActIndex): IndexChange {
  const id = next.act.sourceId
  if (!previous) return { sourceId: id, kind: 'new', summary: `${id}: indexed ${next.act.textEli}` }
  // A unified text keeps its ELI between editions; a new edition shows as a new legal-state date.
  if (
    previous.act.textEli !== next.act.textEli ||
    previous.act.textKind !== next.act.textKind ||
    (next.act.textKind === 'unified' && previous.act.legalStateDate !== next.act.legalStateDate)
  ) {
    return {
      sourceId: id,
      kind: 'new-text',
      summary: `${id}: new text ${previous.act.textEli} (${previous.act.textKind}) → ${next.act.textEli} (${next.act.textKind}, stan prawny ${next.act.legalStateDate})`,
    }
  }
  const before = new Set(previous.pendingAmendments.map((a) => a.eli))
  const added = next.pendingAmendments.filter((a) => !before.has(a.eli))
  if (added.length > 0) {
    return {
      sourceId: id,
      kind: 'amendments',
      summary: `${id}: ${added.length} new amending act(s): ${added.map((a) => a.eli).join(', ')}`,
    }
  }
  const merged = (next.act.appliedAmendments ?? []).filter(
    (eli) => !(previous.act.appliedAmendments ?? []).includes(eli),
  )
  if (merged.length > 0) {
    return {
      sourceId: id,
      kind: 'amendments',
      summary: `${id}: merged amending act(s) ${merged.join(', ')} (stan prawny ${next.act.legalStateDate})`,
    }
  }
  if (JSON.stringify(previous.chunks) !== JSON.stringify(next.chunks)) {
    // Same source text, different chunks: the parser changed.
    return {
      sourceId: id,
      kind: 'reparsed',
      summary: `${id}: re-parsed ${next.act.textEli} (${previous.chunks.length} → ${next.chunks.length} chunks)`,
    }
  }
  return { sourceId: id, kind: 'unchanged', summary: `${id}: unchanged` }
}
