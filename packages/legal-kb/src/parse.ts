import type { LegalChunk, LegalSource, ParagraphStyle } from './types.js'

/** "Dziennik Ustaw – 4 – Poz. 1226": running header on every page of a Dz.U. PDF. */
const PAGE_HEADER = /^\s*Dziennik\s+Ustaw\s+[–-]\s+\d+\s+[–-]\s+Poz\.\s+\d+\s*$/
/** "©Kancelaria Sejmu s. 2/323": running header of a unified text (tekst ujednolicony) from ISAP. */
const UNIFIED_PAGE_HEADER = /^\s*©\s*Kancelaria Sejmu\s+s\.\s*\d+\/\d+\s*$/
/** The preparation date printed right under every unified-text page header. */
const UNIFIED_PAGE_DATE = /^\s*\d{4}-\d{2}-\d{2}\s*$/
/** Start of the unified text's "Opracowano na podstawie: t.j. Dz. U. …" side note (page 1 only). */
const UNIFIED_BASIS_START = /^\s*Opracowano\s+na\b/
/** A number alone on a line, possibly ending the sentence: "1.", "12a;", "3)". */
const WRAPPED_NUMBER = /^\d+[a-z]*[.;,)]?$/
/** A line ending with a word that must be followed by a number: "w pkt", "w ust.", "art.", "lit.", "§". */
const REFERENCE_END = /(?:\b(?:pkt|ust\.|art\.|lit\.|poz\.|nr)|§)$/
/** Wording only Kancelaria Sejmu's footnotes use: "W tym brzmieniu obowiązuje…", "Wejdzie w życie z dniem…", "odnośniku 10". */
const UNIFIED_FOOTNOTE_TEXT =
  /^\s*(?:W\s+tym\s+brzmieniu\s+obowiązuje|Wejd(?:zie|ą)\s+w\s+życie\s+z\s+dniem)|\bodnośnik(?:u|a|iem)?\s+\d+/
/** A footnote reference or footnote start rendered on its own line, e.g. "50)". */
const FOOTNOTE_MARKER = /^\d+\)\s*$/
/** A structural label left alone on a line: "Art. 16a. 1.", "§ 3.", "3.", "2)", "b)". */
const BARE_LABEL =
  /^(?:(?:Art\.|§) ?\d+[a-z]*\.(?: \d+[a-z]*\.)?|\d+[a-z]*\.|\d+[a-z]*\)|[a-z]{1,2}\))$/
const CHAPTER = /^(Rozdział|DZIAŁ|Dział|Oddział)\s+([0-9IVXLC]+[a-zA-Z]*)\s*$/
/** "Art. 46–51. (pominięte)": a range of repealed or omitted units on one line. */
const REPEALED_RANGE = /^(?:Art\.|§)\s*\d+[a-z]*\s*[–-]\s*\d+[a-z]*\.\s*\((?:uchyl|pomin)/
/** "Załącznik nr 2" alone on a line, or "Załącznik (nr 2) do rozporządzenia/ustawy …". */
const ANNEX = /^Załącznik(?: nr (\d+[a-z]*))?(?:\s*$| do (?:rozporządzenia|ustawy))/
/** "Załączniki do rozporządzenia …": a heading above several annexes, not an annex itself. */
const ANNEXES_HEADING = /^Załączniki do (?:rozporządzenia|ustawy)/
const UNIT_START = {
  art: /^Art\.\s*(\d+[a-z]*)\.\s*(.*)$/,
  par: /^§\s*(\d+[a-z]*)\.\s*(.*)$/,
} as const
const USTEP_START = /^(\d+[a-z]*)\.\s+(.*)$/
/** Codes (kodeksy, Ordynacja) divide articles into paragraphs: "Art. 2. § 1. …". */
const ART_PARAGRAPH_START = /^§\s*(\d+[a-z]*)\.\s+(.*)$/
const POINT_START = /^\d+[a-z]*\)\s/
const REPEALED = /^\((uchylony|uchylona|uchylone|pominięty|pominięta|pominięte)\)\.?$/

/** Max characters per chunk before a ustęp is split at point boundaries. */
const MAX_CHUNK_CHARS = 2500
const ANNEX_CHUNK_CHARS = 1500

const MONTHS: Record<string, string> = {
  stycznia: '01',
  lutego: '02',
  marca: '03',
  kwietnia: '04',
  maja: '05',
  czerwca: '06',
  lipca: '07',
  sierpnia: '08',
  września: '09',
  października: '10',
  listopada: '11',
  grudnia: '12',
}

/**
 * Remove PDF artefacts from Dziennik Ustaw text: page headers, footnotes, blank lines,
 * repeated spaces and words hyphenated across line breaks.
 */
export function cleanPdfText(raw: string, asOf: Date = new Date()): string {
  const rawLines = raw.replace(/\r\n?/g, '\n').split('\n')
  // A unified text marks pending wording with brackets instead (see currentWording).
  const lines = rawLines.some((l) => UNIFIED_PAGE_HEADER.test(l))
    ? rawLines
    : selectCurrentVersions(rawLines, asOf)
  const kept: string[] = []
  let inFootnote = false
  let inBasisNote = false
  let afterUnifiedHeader = false
  let unified = false
  /** kept.length at the last blank line of the current page: where a footnote area may begin */
  let keptAtBlank = 0

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ''
    if (PAGE_HEADER.test(line) || UNIFIED_PAGE_HEADER.test(line)) {
      inFootnote = false
      inBasisNote = false
      afterUnifiedHeader = UNIFIED_PAGE_HEADER.test(line)
      unified ||= afterUnifiedHeader
      keptAtBlank = kept.length
      continue
    }
    if (line.trim() === '') {
      if (!inFootnote) keptAtBlank = kept.length
      continue
    }
    if (afterUnifiedHeader) {
      afterUnifiedHeader = false
      if (UNIFIED_PAGE_DATE.test(line)) continue
    }
    if (unified && !inFootnote) {
      const noteEnd = marginNoteEnd(lines, i)
      if (noteEnd !== undefined) {
        i = noteEnd
        continue
      }
      // A footnote continued from the previous page has no "N)" marker. Its wording gives it away;
      // everything since the blank line above it belongs to the footnote area.
      if (UNIFIED_FOOTNOTE_TEXT.test(line)) {
        kept.length = keptAtBlank
        inFootnote = true
        continue
      }
    }
    // The basis note runs until the next page header; it is metadata, read by parseUnifiedHeader.
    if (UNIFIED_BASIS_START.test(line)) inBasisNote = true
    if (inFootnote || inBasisNote) continue

    const previous = kept[kept.length - 1]
    if (FOOTNOTE_MARKER.test(line)) {
      const prevRawBlank = (lines[i - 1] ?? '').trim() === ''
      const next = lines[i + 1] ?? ''
      // A footnote body sits at the page bottom: blank line, "N)", then indented text.
      if (prevRawBlank && /^\s+\S/.test(next)) {
        inFootnote = true
        continue
      }
      // A point label lands on its own line only when a superscript reference follows it
      // ("2)" then "2)" then text). Any other lone "N)" is a footnote reference: drop it.
      if (!FOOTNOTE_MARKER.test(next)) continue
    }

    const normalized = line.replace(/[ \t ]+/g, ' ').trim()
    if (previous !== undefined && /\p{L}-$/u.test(previous) && /^\p{Ll}/u.test(normalized)) {
      kept[kept.length - 1] = previous.slice(0, -1) + normalized
    } else if (
      previous !== undefined &&
      WRAPPED_NUMBER.test(normalized) &&
      REFERENCE_END.test(previous)
    ) {
      // "… niewymienionym w pkt" / "1.": a reference wrapped to the next line, not a new ustęp.
      kept[kept.length - 1] = `${previous} ${normalized}`
    } else if (
      previous !== undefined &&
      (BARE_LABEL.test(previous) || /^[;,.)]/.test(normalized))
    ) {
      // Join text onto a label left alone on its line, or punctuation orphaned by a removed marker.
      const separator = /^[;,.)]/.test(normalized) ? '' : ' '
      kept[kept.length - 1] = previous + separator + normalized
    } else {
      kept.push(normalized)
    }
  }
  return kept.join('\n')
}

/** First words of a footnote body in a consolidated text ("N)" on the line before). */
const FOOTNOTE_BODY = new RegExp(
  `^\\s*(?:${[
    'W tym brzmieniu',
    'W brzmieniu ustalonym',
    'Ze zmian\\p{L}* wprowadzon',
    'Dodan\\p{L}* przez',
    'Uchylon\\p{L}* przez',
    'Zmienion\\p{L}* przez',
    'Przez (?:§|art\\.)',
    'Wszed\\p{L}* w życie',
    'Wesz\\p{L}* w życie',
    'Utraci\\p{L}* moc',
    'Zmiany (?:tekstu|wymienion)',
    'Niniejsz\\p{L}* (?:ustaw|rozporządzeni)\\p{L}* (?:wdraża|zostało|został)',
    'Minister \\p{L}+ kieruje',
  ]
    .map((phrase) => phrase.replace(/ /g, '\\s+'))
    .join('|')})`,
  'u',
)
/** Wording that gives away an indented footnote body whose first words vary ("Zdanie pierwsze w brzmieniu ustalonym przez …"). */
const FOOTNOTE_HINT =
  /\b(?:dodan\p{L}*|uchylon\p{L}*|zmienion\p{L}*|skreślon\p{L}*|w\s+brzmieniu\s+ustalonym)\s+przez\s+(?:§|art\.)|\bodnośnik\p{L}*\s+\d+/iu
/** A label opening a unit's text, by level: § or article, ustęp, point, letter. */
const VERSION_LEVELS = [
  /^\s*(?:§|Art\.)\s*\d+[a-z]*\./,
  /^\s*\d+[a-z]*\.(?:\s|$)/,
  /^\s*\d+[a-z]*\)(?:\s|$)/,
  /^\s*[a-z]{1,2}\)(?:\s|$)/,
]
const STRUCTURE_BREAK = /^\s*(?:Rozdział|DZIAŁ|Dział|Oddział|Załącznik)\b/

function polishDate(text: string): string | undefined {
  const m = /(\d{1,2})\s+(\p{L}+)\s+(\d{4})\s*r\./u.exec(text)
  const month = m ? MONTHS[m[2]?.toLowerCase() ?? ''] : undefined
  return m && month ? `${m[3]}-${month}-${(m[1] ?? '').padStart(2, '0')}` : undefined
}

interface Footnotes {
  bodies: Map<string, string>
  /** Indexes of the lines that hold footnote bodies (markers included) */
  lines: Set<number>
}

const FOOTNOTE_MARKER_LINE = /^\s*(\d+)\)\s*$/

function isFootnoteStart(next: string): boolean {
  return FOOTNOTE_BODY.test(next) || (/^\s{2,}\S/.test(next) && FOOTNOTE_HINT.test(next))
}

/** The body of the footnote whose "N)" marker is at `marker`, and the index after it. */
function readFootnoteBody(lines: string[], marker: number): { body: string; end: number } {
  const parts: string[] = []
  let j = marker + 1
  for (; j < lines.length; j++) {
    const line = lines[j] ?? ''
    const nextMarker = j > marker + 1 && FOOTNOTE_MARKER_LINE.test(line)
    if (line === '' || PAGE_HEADER.test(line) || nextMarker) break
    parts.push(line.trim())
  }
  // Join words hyphenated across lines ("paździer- nika") so dates parse.
  const body = parts
    .join(' ')
    .replace(/\s+/g, ' ')
    .replace(/(\p{L})- (\p{Ll})/gu, '$1$2')
  return { body: body.trim(), end: j }
}

/** Footnote bodies of a consolidated text by number: "N)" then text that only footnotes use. */
function collectFootnotes(lines: string[]): Footnotes {
  const bodies = new Map<string, string>()
  const bodyLines = new Set<number>()
  for (let i = 0; i < lines.length; i++) {
    const number = FOOTNOTE_MARKER_LINE.exec(lines[i] ?? '')?.[1]
    if (!number || !isFootnoteStart(lines[i + 1] ?? '')) continue
    const { body, end } = readFootnoteBody(lines, i)
    bodies.set(number, body)
    for (let k = i; k < end; k++) bodyLines.add(k)
  }
  return { bodies, lines: bodyLines }
}

/** The date after `phrase` in a footnote, e.g. "wszedł w życie z dniem 31 października 2016 r.". */
function dateAfter(body: string, phrase: RegExp): string | undefined {
  const [, rest] = body.split(phrase)
  return rest === undefined ? undefined : polishDate(rest)
}

const ENTERED = /(?:wszedł|weszła|weszło|weszły)\s+w\s+życie\s+z\s+dniem/
const WILL_ENTER = /(?:wejdzie|wejdą)\s+w\s+życie\s+z\s+dniem/

/**
 * Whether the wording marked with footnote `n` is in force on `today`:
 * "obowiązuje do dnia D" → until D; "obowiązuje do wejścia w życie zmiany z odnośnika M" → while M is not;
 * "wszedł w życie z dniem D" / "wejdzie w życie z dniem D" → from D ("z dniem wdrożenia" → not yet);
 * "Ze zmianą wprowadzoną przez …, o którym mowa w odnośniku M" → like M.
 */
function footnoteInForce(
  bodies: Map<string, string>,
  n: string,
  today: string,
  depth = 0,
): boolean {
  const body = bodies.get(n) ?? ''
  if (depth > 5) return true
  const until = dateAfter(body, /obowiązuje\s+do\s+dnia/)
  if (until) return until >= today
  const pending = /obowiązuje do wejścia w życie zmiany, o której mowa w odnośniku (\d+)/.exec(
    body,
  )?.[1]
  if (pending) return !footnoteInForce(bodies, pending, today, depth + 1)
  const entered = dateAfter(body, ENTERED)
  if (entered) return entered <= today
  if (/(?:wejdzie|wejdą)\s+w\s+życie\s+z\s+dniem\s+wdrożenia/.test(body)) return false
  const from = dateAfter(body, WILL_ENTER)
  if (from) return from <= today
  const via = /odnośnik\p{L}*\s+(\d+)/u.exec(body)?.[1]
  if (via && via !== n && /Ze zmian|W brzmieniu ustalonym|Dodan|Przez/.test(body))
    return footnoteInForce(bodies, via, today, depth + 1)
  return true
}

/**
 * Drop the label a reference follows. Returns the level whose wording is skipped next,
 * or -1 when the reference does not follow a label.
 */
function dropVersionLabel(out: string[]): number {
  let at = out.length - 1
  while (at >= 0 && (out[at] ?? '').trim() === '') at--
  const label = out[at] ?? ''
  const level = VERSION_LEVELS.findIndex((re) => re.test(label))
  if (level < 0) return -1
  // "§ 6. 1." keeps "§ 6." when only its ustęp 1 is dropped.
  const outer = /^(\s*(?:§|Art\.)\s*\d+[a-z]*\.)\s*\d+[a-z]*\.\s*$/.exec(label)?.[1]
  if (outer) {
    out[at] = outer
    return 1
  }
  out.splice(at, 1)
  return level
}

/** Whether `line` ends the skipped wording of a unit at `skipLevel`. */
function endsSkippedUnit(line: string, skipLevel: number): boolean {
  const level = VERSION_LEVELS.findIndex((re) => re.test(line))
  return STRUCTURE_BREAK.test(line) || (level >= 0 && level <= skipLevel)
}

/**
 * A consolidated text prints both wordings of a provision whose change is not in force yet, each
 * with a footnote: "W tym brzmieniu obowiązuje do wejścia w życie zmiany, o której mowa w odnośniku 8"
 * on the current one, "Ze zmianą wprowadzoną przez … (odnośnik 4)" on the future one, where footnote 4
 * says the change "wejdzie w życie z dniem …". Keep the wording in force on `asOf`, and drop all
 * footnote bodies.
 */
export function selectCurrentVersions(lines: string[], asOf: Date): string[] {
  const today = asOf.toISOString().slice(0, 10)
  const footnotes = collectFootnotes(lines)
  if (footnotes.bodies.size === 0) return lines

  const out: string[] = []
  let skipLevel = -1
  for (const [i, line] of lines.entries()) {
    if (footnotes.lines.has(i)) continue
    if (skipLevel >= 0) {
      if (endsSkippedUnit(line, skipLevel)) skipLevel = -1
      else if (!PAGE_HEADER.test(line)) continue
    }
    const ref = FOOTNOTE_MARKER_LINE.exec(line)?.[1]
    if (ref && footnotes.bodies.has(ref) && !footnoteInForce(footnotes.bodies, ref, today)) {
      skipLevel = dropVersionLabel(out)
      continue
    }
    out.push(line)
  }
  return out
}

/**
 * Date of the legal state of a consolidated text, from the announcement's
 * "zmian wynikających z przepisów ogłoszonych przed dniem 26 sierpnia 2025 r." clause.
 */
export function parseLegalStateDate(text: string): string | undefined {
  const match = /ogłoszonych\s+przed\s+dniem\s+(\d{1,2})\s+(\p{L}+)\s+(\d{4})\s*r\./u.exec(text)
  if (!match) return undefined
  const [, day, monthName, year] = match
  const month = MONTHS[monthName?.toLowerCase() ?? '']
  if (!day || !month || !year) return undefined
  return `${year}-${month}-${day.padStart(2, '0')}`
}

/** Longest line of a margin note; the note column is narrow, provisions use the full width. */
const MARGIN_NOTE_LINE = 30
const MARGIN_NOTE_MAX_LINES = 14
/** First line of an article, §, ustęp or point: where a unit's own wording begins. */
/** Nothing but an optional article/§ label: "", "Art. 91. " */
const LABEL_ONLY = /^\s*(?:(?:Art\.|§)\s*\d+[a-z]*\.\s*)?$/
const UNIT_LINE =
  /^\s*(?:Art\.\s*\d+[a-z]*\.|§\s*\d+[a-z]*\.|\d+[a-z]*\.\s|\d+[a-z]*\)\s|[a-z]{1,2}\)\s)/
/** "Nowe brzmienie …", "Dodany ust. …", "Przepis uchylający …", "Zmiana w pkt …", "Uchylenie …" */
const MARGIN_NOTE_START = /^\s*(?:Nowe\s+brzmienie|Dodan[aeyi]|Przepis|Zmian[ay]|Uchyl)/

/**
 * A unified text announces changes not yet in force in a narrow margin column:
 * "Nowe brzmienie / pkt 12 w ust. 1 w / art. 53 wejdzie w / życie z dn. / 1.01.2027 r. (Dz. / U. z 2026 r. poz. / 875)."
 * Returns the index of the note's last line when a note starts at `start`.
 */
function marginNoteEnd(lines: string[], start: number): number | undefined {
  if (!MARGIN_NOTE_START.test(lines[start] ?? '')) return undefined
  const parts: string[] = []
  for (let i = start; i < lines.length && i < start + MARGIN_NOTE_MAX_LINES; i++) {
    const line = (lines[i] ?? '').trim()
    if (line === '' || line.length > MARGIN_NOTE_LINE) return undefined
    parts.push(line)
    if (/\d\)\.?$/.test(line)) {
      const note = parts.join(' ').replace(/\s+/g, ' ')
      return /w\s+życie\s+z\s+(?:dn\.|dniem)/.test(note) && /poz\.\s*\d+\)/.test(note)
        ? i
        : undefined
    }
  }
  return undefined
}

/**
 * Text in force on the unified text's date. Kancelaria Sejmu marks a pending change by keeping
 * the current wording in [square brackets] next to the future wording in <angle brackets>.
 */
export function currentWording(text: string): string {
  const paired = text.replace(/<[^<>]*>/g, '').replace(/\[([^[\]]*)\]/g, '$1')
  const lines = dropUnpairedClosers(paired.split('\n'))
    .join('\n')
    .replace(/[<>]/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
  return joinBareLabels(lines).join('\n')
}

/**
 * PDF extraction sometimes loses an opening "<". A ">" that ends a unit closes future wording of
 * that whole unit: blank it from the unit's first line. A ">" right after a label ("Art. 91. >1. …")
 * closes wording that ended before this unit: drop just the character.
 */
function dropUnpairedClosers(lines: string[]): string[] {
  const out = [...lines]
  for (let i = 0; i < out.length; i++) {
    const line = out[i] ?? ''
    const marker = line.indexOf('>')
    if (marker < 0) continue
    if (LABEL_ONLY.test(line.slice(0, marker))) {
      out[i] = line.slice(0, marker) + line.slice(marker + 1).trimStart()
      continue
    }
    let start = i
    while (start > 0 && !UNIT_LINE.test(out[start] ?? '')) start--
    out.fill('', start, i + 1)
  }
  return out
}

/** "[3." then a footnote reference then the text: once the bracket is gone, join the lone label with its text. */
function joinBareLabels(lines: string[]): string[] {
  const joined: string[] = []
  for (const line of lines) {
    const previous = joined[joined.length - 1]
    if (previous !== undefined && BARE_LABEL.test(previous))
      joined[joined.length - 1] = `${previous} ${line}`
    else joined.push(line)
  }
  return joined
}

export interface UnifiedHeader {
  /** Date the unified text was prepared (ISO), printed under the first page header */
  stateDate: string
  /** ELIs the text is based on: the consolidated text first, then every amending act merged into it */
  basis: string[]
}

/**
 * Read the header of a unified text (tekst ujednolicony) prepared by Kancelaria Sejmu:
 * "©Kancelaria Sejmu s. 1/323 / 2026-12-22" and the side note
 * "Opracowano na podstawie: t.j. Dz. U. z 2024 r. poz. 1251, z 2025 r. poz. 820, 1006, …".
 * Works on raw PDF text (before cleanPdfText, which drops both).
 */
export function parseUnifiedHeader(raw: string): UnifiedHeader | undefined {
  const date = /©\s*Kancelaria Sejmu\s+s\.\s*1\/\d+\s*\n\s*(\d{4}-\d{2}-\d{2})/.exec(raw)?.[1]
  const note = /Opracowano\s+na\s+podstawie:\s*([\s\S]*?)\n\s*\n/.exec(raw)?.[1]
  if (!date || !note) return undefined
  const flat = note.replace(/\s+/g, ' ')
  const basis: string[] = []
  for (const [, year, positions] of flat.matchAll(/z (\d{4}) r\. poz\. ([\d, ]+)/g)) {
    for (const pos of (positions ?? '')
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)) {
      basis.push(`DU/${year}/${pos}`)
    }
  }
  return basis.length > 0 ? { stateDate: date, basis } : undefined
}

/**
 * Compare unit numbers in statute order: "33" < "33a" < "34", and "80c" < "80ca" < "80cc" < "80d".
 * Suffixes inserted by amendments sort lexicographically.
 */
export function compareUnitNumbers(a: string, b: string): number {
  const [, numA = '0', sufA = ''] = /^(\d+)([a-z]*)$/.exec(a) ?? []
  const [, numB = '0', sufB = ''] = /^(\d+)([a-z]*)$/.exec(b) ?? []
  const diff = Number(numA) - Number(numB)
  if (diff !== 0) return diff
  return sufA < sufB ? -1 : sufA > sufB ? 1 : 0
}

interface RawUnit {
  kind: 'art' | 'par' | 'annex'
  number: string
  chapter: string | undefined
  lines: string[]
}

/**
 * Split cleaned act text into citable chunks.
 * Structure is detected from line starts; unit and ustęp numbers must increase,
 * which rejects false positives such as wrapped lines starting with "2. ".
 */
export function parseAct(cleanText: string, source: LegalSource): LegalChunk[] {
  const units = splitUnits(bodyOf(cleanText, source), source)
  const chunks: LegalChunk[] = []

  for (const unit of units) {
    if (unit.kind === 'annex') {
      chunks.push(...annexChunks(unit, source))
      continue
    }
    const body = unit.lines.join('\n').trim()
    // A unit repealed as a whole starts with "(uchylony)"; anything after it is a stray heading.
    if (body === '' || REPEALED.test(unit.lines[0]?.trim() ?? '')) continue

    const { style, parts } = splitParagraphs(unit)
    if (parts.length === 0) {
      chunks.push(...sized(unit, source, undefined, undefined, body))
      continue
    }
    for (const part of parts) {
      if (REPEALED.test(part.text)) continue
      chunks.push(...sized(unit, source, part.number, style, part.text))
    }
  }
  return chunks
}

/** Drop the announcement preamble of a consolidated text and anything before unit 1. */
function bodyOf(text: string, source: LegalSource): string[] {
  const lines = text.split('\n')
  const annexOfAnnouncement = lines.findIndex((l) => /^Załącznik do obwieszczenia/.test(l))
  const from = annexOfAnnouncement >= 0 ? annexOfAnnouncement + 1 : 0
  const firstUnit = lines.findIndex(
    (l, i) => i >= from && UNIT_START[source.unit].exec(l)?.[1] === '1',
  )
  if (firstUnit < 0)
    throw new Error(`No "${source.unit === 'art' ? 'Art. 1.' : '§ 1.'}" found in ${source.id}`)

  // Keep the chapter heading directly above unit 1, if any.
  let start = firstUnit
  for (let i = firstUnit - 1; i >= Math.max(from, firstUnit - 3); i--) {
    if (CHAPTER.test(lines[i] ?? '')) start = i
  }
  return lines.slice(start)
}

function splitUnits(lines: string[], source: LegalSource): RawUnit[] {
  const units: RawUnit[] = []
  let chapter: string | undefined
  let current: RawUnit | undefined
  let lastNumber: string | undefined

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ''

    // Annexes follow the last unit; before that, such lines are cross-references in the text.
    if (lastNumber !== undefined && ANNEXES_HEADING.test(line)) {
      current = undefined
      continue
    }
    const annex = lastNumber !== undefined ? ANNEX.exec(line) : null
    if (annex) {
      const number = annex[1] ?? '1'
      // PDFs repeat the annex label (page label + title); keep appending to the same annex.
      if (current?.kind === 'annex' && current.number === number) continue
      current = { kind: 'annex', number, chapter: undefined, lines: [line] }
      units.push(current)
      continue
    }
    if (current?.kind === 'annex') {
      current.lines.push(line)
      continue
    }

    if (REPEALED_RANGE.test(line)) continue

    const chapterMatch = CHAPTER.exec(line)
    if (chapterMatch) {
      // Titles may wrap over several lines; they end where the next unit or heading starts.
      const title: string[] = []
      while (title.length < 4) {
        const next = lines[i + 1] ?? ''
        if (next === '' || UNIT_START[source.unit].test(next) || CHAPTER.test(next)) break
        title.push(next)
        i++
      }
      chapter = [chapterMatch[1], chapterMatch[2], ...title].join(' ')
      continue
    }

    const unitMatch = UNIT_START[source.unit].exec(line)
    const unitNumber = unitMatch?.[1]
    if (
      unitNumber &&
      (lastNumber === undefined || compareUnitNumbers(unitNumber, lastNumber) > 0)
    ) {
      current = { kind: source.unit, number: unitNumber, chapter, lines: [unitMatch?.[2] ?? ''] }
      units.push(current)
      lastNumber = unitNumber
      continue
    }

    current?.lines.push(line)
  }
  return units
}

/**
 * Split a unit into ustępy ("1.") or, for articles of codes, into paragraphs ("§ 1.").
 * The style is decided by how the unit's text starts.
 */
function splitParagraphs(unit: RawUnit): {
  style: ParagraphStyle
  parts: { number: string; text: string }[]
} {
  const first = unit.lines.find((l) => l.trim() !== '') ?? ''
  const style: ParagraphStyle =
    unit.kind === 'art' && ART_PARAGRAPH_START.test(first) ? 'par' : 'ust'
  return {
    style,
    parts: splitNumbered(unit.lines, style === 'par' ? ART_PARAGRAPH_START : USTEP_START),
  }
}

function splitNumbered(lines: string[], marker: RegExp): { number: string; text: string }[] {
  const ustepy: { number: string; lines: string[] }[] = []
  let last: string | undefined

  for (const line of lines) {
    const match = marker.exec(line)
    const number = match?.[1]
    const isNext =
      number !== undefined &&
      (last === undefined ? number === '1' : compareUnitNumbers(number, last) > 0)
    if (match && isNext) {
      ustepy.push({ number, lines: [match[2] ?? ''] })
      last = number
    } else if (ustepy.length > 0) {
      ustepy[ustepy.length - 1]?.lines.push(line)
    } else if (line.trim() !== '') {
      // Text before the first ustęp means the unit is not divided into ustępy.
      return []
    }
  }
  return ustepy.map((u) => ({ number: u.number, text: u.lines.join('\n').trim() }))
}

/** Emit one chunk, or several when the text is long, splitting only at point boundaries. */
function sized(
  unit: RawUnit,
  source: LegalSource,
  paragraph: string | undefined,
  paragraphStyle: ParagraphStyle | undefined,
  text: string,
): LegalChunk[] {
  const parts = splitAtPoints(text, MAX_CHUNK_CHARS)
  return parts.map((part, index) =>
    makeChunk(source, {
      kind: unit.kind,
      number: unit.number,
      paragraph,
      paragraphStyle,
      part: parts.length > 1 ? index + 1 : undefined,
      chapter: unit.chapter,
      text: part,
    }),
  )
}

function splitAtPoints(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text]
  const lines = text.split('\n')
  const parts: string[] = []
  let buffer: string[] = []
  let size = 0
  for (const line of lines) {
    if (size + line.length > maxChars && buffer.length > 0 && POINT_START.test(line)) {
      parts.push(buffer.join('\n'))
      buffer = []
      size = 0
    }
    buffer.push(line)
    size += line.length + 1
  }
  if (buffer.length > 0) parts.push(buffer.join('\n'))
  return parts
}

function annexChunks(unit: RawUnit, source: LegalSource): LegalChunk[] {
  const parts: string[] = []
  let buffer: string[] = []
  let size = 0
  for (const line of unit.lines) {
    if (size + line.length > ANNEX_CHUNK_CHARS && buffer.length > 0) {
      parts.push(buffer.join('\n'))
      buffer = []
      size = 0
    }
    buffer.push(line)
    size += line.length + 1
  }
  if (buffer.length > 0) parts.push(buffer.join('\n'))

  return parts.map((text, index) =>
    makeChunk(source, {
      kind: 'annex',
      number: unit.number,
      paragraph: undefined,
      paragraphStyle: undefined,
      part: parts.length > 1 ? index + 1 : undefined,
      chapter: undefined,
      text,
    }),
  )
}

function makeChunk(
  source: LegalSource,
  unit: {
    kind: LegalChunk['kind']
    number: string
    paragraph: string | undefined
    paragraphStyle: ParagraphStyle | undefined
    part: number | undefined
    chapter: string | undefined
    text: string
  },
): LegalChunk {
  const citation = formatCitation(
    source,
    unit.kind,
    unit.number,
    unit.paragraph,
    unit.paragraphStyle,
  )
  const id = [
    source.id,
    unit.kind,
    unit.number,
    unit.paragraph && `${unit.paragraphStyle === 'par' ? 'par' : 'ust'}${unit.paragraph}`,
    unit.part && `p${unit.part}`,
  ]
    .filter(Boolean)
    .join('-')
  return {
    id,
    sourceId: source.id,
    kind: unit.kind,
    number: unit.number,
    ...(unit.paragraph !== undefined && { paragraph: unit.paragraph }),
    ...(unit.paragraphStyle === 'par' && { paragraphStyle: 'par' as const }),
    ...(unit.part !== undefined && { part: unit.part }),
    ...(unit.chapter !== undefined && { chapter: unit.chapter }),
    text: unit.text,
    citation,
  }
}

export function formatCitation(
  source: LegalSource,
  kind: LegalChunk['kind'],
  number: string,
  paragraph?: string,
  paragraphStyle?: ParagraphStyle,
): string {
  const head =
    kind === 'annex'
      ? `załącznik nr ${number} do`
      : kind === 'art'
        ? `art. ${number}`
        : `§ ${number}`
  const ust = paragraph ? (paragraphStyle === 'par' ? ` § ${paragraph}` : ` ust. ${paragraph}`) : ''
  return kind === 'annex' ? `${head} ${source.citeName}` : `${head}${ust} ${source.citeName}`
}
