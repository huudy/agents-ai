import type { LegalChunk, LegalSource, ParagraphStyle } from './types.js'

/** "Dziennik Ustaw – 4 – Poz. 1226": running header on every page of a Dz.U. PDF. */
const PAGE_HEADER = /^\s*Dziennik Ustaw\s+[–-]\s+\d+\s+[–-]\s+Poz\.\s+\d+\s*$/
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
export function cleanPdfText(raw: string): string {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n')
  const kept: string[] = []
  let inFootnote = false

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ''
    if (PAGE_HEADER.test(line)) {
      inFootnote = false
      continue
    }
    if (inFootnote || line.trim() === '') continue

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
