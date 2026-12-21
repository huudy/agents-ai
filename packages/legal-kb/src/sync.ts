import pdfParse from 'pdf-parse'
import { type EliClient, eliOrder } from './eli.js'
import { cleanPdfText, parseAct, parseLegalStateDate } from './parse.js'
import type { ActIndex, LegalSource, PendingAmendment } from './types.js'

export type PdfTextExtractor = (pdf: Uint8Array) => Promise<string>

export const extractPdfText: PdfTextExtractor = async (pdf) =>
  (await pdfParse(Buffer.from(pdf))).text

const CONSOLIDATED_REF = 'Inf. o tekście jednolitym'
const AMENDING_REF = 'Akty zmieniające'

/**
 * Build a fresh index for one act:
 * 1. pick the newest consolidated text (or the base act when there is none),
 * 2. download and parse its PDF into citable chunks,
 * 3. list amending acts published after the text's legal-state date.
 */
export async function buildActIndex(
  client: EliClient,
  source: LegalSource,
  extract: PdfTextExtractor = extractPdfText,
  now: () => Date = () => new Date(),
): Promise<ActIndex> {
  const base = await client.getAct(source.eli)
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
  if (previous.act.textEli !== next.act.textEli) {
    return {
      sourceId: id,
      kind: 'new-text',
      summary: `${id}: new text ${previous.act.textEli} → ${next.act.textEli} (stan prawny ${next.act.legalStateDate})`,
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
