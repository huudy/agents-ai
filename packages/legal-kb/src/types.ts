/** A legal act we track, identified by its ELI address in the Sejm API (e.g. "DU/2011/151"). */
export interface LegalSource {
  /** Stable short id used in file names and tool calls, e.g. "ukp" */
  id: string
  /** ELI of the base act (not of a consolidated text) */
  eli: string
  /** Human title, e.g. "Ustawa o kierujących pojazdami" */
  title: string
  /** Genitive form used in citations: "art. 33 ust. 1 <citeName>" */
  citeName: string
  /** Top-level unit: articles ("Art.") in statutes, paragraphs ("§") in regulations */
  unit: 'art' | 'par'
  /** How people refer to the act in free text, used to resolve citations ("Ustawa prawo o ruchu drogowym") */
  aliases?: RegExp[]
}

/** A domain pack: a named set of acts answered together (driving, tax, …). */
export interface LegalPack {
  id: string
  title: string
  sources: LegalSource[]
}

/** Which text of the act was indexed and what legal state it reflects. */
export interface ActVersion {
  sourceId: string
  baseEli: string
  title: string
  /** ELI of the indexed text: the latest consolidated text, or the base act when none exists or the text is unified */
  textEli: string
  /** unified: tekst ujednolicony from ISAP – not an official text, but has every amendment in force merged in */
  textKind: 'consolidated' | 'unified' | 'original'
  /** Amendments published on or after this date are NOT reflected in the text (ISO date) */
  legalStateDate: string
  /** Direct link to the indexed PDF */
  sourceUrl: string
  /** Amending acts merged into the text by an amendment file (ELI ids), oldest first */
  appliedAmendments?: string[]
  fetchedAt: string
}

/** An amending act published after the indexed text, so its changes are not in the chunks. */
export interface PendingAmendment {
  eli: string
  title: string
  announcementDate: string | null
  entryIntoForce: string | null
  url: string
}

/** The smallest citable piece of an act: one ustęp, a whole article, or an annex fragment. */
export interface LegalChunk {
  id: string
  sourceId: string
  kind: 'art' | 'par' | 'annex'
  /** Article / paragraph / annex number, e.g. "33", "5a" */
  number: string
  /** Ustęp number ("ust. 2"), or paragraph number ("§ 2") in articles of codes */
  paragraph?: string
  /** "par" when `paragraph` is a § of a code's article; absent for ustępy */
  paragraphStyle?: ParagraphStyle
  /** Part index when a long ustęp was split (1-based) */
  part?: number
  chapter?: string
  text: string
  /** Ready-to-quote citation, e.g. "art. 33 ust. 1 ustawy o kierujących pojazdami" */
  citation: string
  /** Amending acts merged into this provision by an amendment file (ELI ids) */
  amendedBy?: string[]
}

/** How an article is subdivided: ustępy ("ust. 1") or code paragraphs ("§ 1"). */
export type ParagraphStyle = 'ust' | 'par'

export interface ActIndex {
  schemaVersion: 1
  act: ActVersion
  pendingAmendments: PendingAmendment[]
  chunks: LegalChunk[]
}

export interface SearchHit {
  chunk: LegalChunk
  score: number
}
