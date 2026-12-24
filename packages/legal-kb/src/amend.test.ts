import { describe, expect, test } from 'bun:test'
import { type AmendmentFile, applyAmendments, normalizeLegal } from './amend.js'
import type { ActIndex, LegalChunk, LegalSource } from './types.js'

const source: LegalSource = {
  id: 'reg',
  eli: 'DU/2018/1',
  title: 'Rozporządzenie',
  citeName: 'rozporządzenia w sprawie testów',
  unit: 'par',
}

const chunk = (id: string, number: string, text: string, paragraph?: string): LegalChunk => ({
  id,
  sourceId: 'reg',
  kind: 'par',
  number,
  ...(paragraph ? { paragraph } : {}),
  text,
  citation: `§ ${number}${paragraph ? ` ust. ${paragraph}` : ''} rozporządzenia w sprawie testów`,
})

const index = (): ActIndex => ({
  schemaVersion: 1,
  act: {
    sourceId: 'reg',
    baseEli: 'DU/2018/1',
    title: 'Rozporządzenie',
    textEli: 'DU/2018/1',
    textKind: 'original',
    legalStateDate: '2018-01-01',
    sourceUrl: 'u',
    fetchedAt: 'f',
  },
  pendingAmendments: [
    {
      eli: 'DU/2024/9',
      title: 'zm',
      announcementDate: '2024-01-01',
      entryIntoForce: '2024-02-01',
      url: 'u',
    },
    {
      eli: 'DU/2027/1',
      title: 'zm',
      announcementDate: '2026-12-01',
      entryIntoForce: '2027-01-01',
      url: 'u',
    },
  ],
  chunks: [
    chunk(
      'reg-par-1-ust1',
      '1',
      'Szkolenie obejmuje:\n1) część teoretyczną;\n2) część praktyczną.',
      '1',
    ),
    chunk('reg-par-1-ust2', '1', 'Zajęcia trwają 30 godzin.', '2'),
    chunk('reg-par-2', '2', 'Przepis do uchylenia.'),
    {
      id: 'reg-annex-1',
      sourceId: 'reg',
      kind: 'annex',
      number: '1',
      text: 'Załącznik nr 1\nSTARY WZÓR',
      citation: 'załącznik nr 1 do rozporządzenia w sprawie testów',
    },
  ],
})

const AMENDING = [
  'ROZPORZĄDZENIE zmieniające',
  '§ 1. W rozporządzeniu wprowadza się następujące zmiany:',
  '1) w § 1 w ust. 1 w pkt 2 kropkę zastępuje się średnikiem i dodaje się pkt 3 w brzmieniu:',
  '„3) egzamin wewnętrzny.”;',
  '2) w § 1 ust. 2 wyrazy „30 godzin” zastępuje się wyrazami „40 godzin”;',
  '3) po ust. 2 dodaje się ust. 3 w brzmieniu:',
  '„3. Zajęcia prowadzi instruk-',
  'tor.”;',
  '4) uchyla się § 2;',
  '5) załącznik nr 1 otrzymuje brzmienie określone w załączniku do niniejszego rozporządzenia.',
  '§ 2. Rozporządzenie wchodzi w życie z dniem 1 lutego 2024 r.',
  'Załącznik do rozporządzenia Ministra z dnia 1 stycznia 2024 r.',
  'Załącznik nr 1',
  'NOWY WZÓR',
].join('\n')

const file = (changes: AmendmentFile['amendments'][number]['changes']): AmendmentFile => ({
  schemaVersion: 1,
  sourceId: 'reg',
  baseTextEli: 'DU/2018/1',
  amendments: [{ eli: 'DU/2024/9', entryIntoForce: '2024-02-01', changes }],
})

const apply = (f: AmendmentFile) =>
  applyAmendments(index(), f, { texts: new Map([['DU/2024/9', AMENDING]]) }, source)

describe('applyAmendments', () => {
  test('merges verified changes and marks what changed', () => {
    const result = apply(
      file([
        {
          op: 'edit',
          chunk: 'reg-par-1-ust1',
          find: '2) część praktyczną.',
          replace: '2) część praktyczną;',
        },
        { op: 'append', chunk: 'reg-par-1-ust1', text: '3) egzamin wewnętrzny.' },
        { op: 'edit', chunk: 'reg-par-1-ust2', find: '30 godzin', replace: '40 godzin' },
        {
          op: 'add',
          after: 'reg-par-1-ust2',
          unit: { kind: 'par', number: '1', paragraph: '3', text: 'Zajęcia prowadzi instruktor.' },
        },
        { op: 'remove', chunk: 'reg-par-2' },
        { op: 'replaceAnnex', annex: '1', from: '1' },
      ]),
    )
    const byId = new Map(result.chunks.map((c) => [c.id, c]))

    expect(byId.get('reg-par-1-ust1')?.text).toBe(
      'Szkolenie obejmuje:\n1) część teoretyczną;\n2) część praktyczną;\n3) egzamin wewnętrzny.',
    )
    expect(byId.get('reg-par-1-ust2')?.text).toBe('Zajęcia trwają 40 godzin.')
    expect(byId.get('reg-par-1-ust3')).toMatchObject({
      text: 'Zajęcia prowadzi instruktor.',
      citation: '§ 1 ust. 3 rozporządzenia w sprawie testów',
      amendedBy: ['DU/2024/9'],
    })
    expect(byId.has('reg-par-2')).toBe(false)
    expect(byId.get('reg-annex-1')?.text).toContain('NOWY WZÓR')
    expect(byId.get('reg-annex-1')?.citation).toBe(
      'załącznik nr 1 do rozporządzenia w sprawie testów',
    )
    expect(result.chunks.map((c) => c.id)).toEqual([
      'reg-par-1-ust1',
      'reg-par-1-ust2',
      'reg-par-1-ust3',
      'reg-annex-1',
    ])
    expect(result.act.legalStateDate).toBe('2024-02-01')
    expect(result.act.appliedAmendments).toEqual(['DU/2024/9'])
    expect(result.pendingAmendments.map((a) => a.eli)).toEqual(['DU/2027/1'])
  })

  test('rejects wording that is not in the amending act, and passages that are missing or repeated', () => {
    expect(() =>
      apply(
        file([{ op: 'edit', chunk: 'reg-par-1-ust2', find: '30 godzin', replace: '50 godzin' }]),
      ),
    ).toThrow('is not in the amending act')
    expect(() =>
      apply(
        file([{ op: 'edit', chunk: 'reg-par-1-ust2', find: '99 godzin', replace: '40 godzin' }]),
      ),
    ).toThrow('found 0×')
    expect(() =>
      apply(
        file([
          { op: 'insert', chunk: 'reg-par-1-ust1', after: 'część', text: '3) egzamin wewnętrzny.' },
        ]),
      ),
    ).toThrow('found 2×')
    expect(() => apply(file([{ op: 'remove', chunk: 'reg-par-9' }]))).toThrow('unknown chunk')
  })

  test('skips acts that change nothing in the text, but still records them as merged', () => {
    const result = applyAmendments(
      index(),
      {
        schemaVersion: 1,
        sourceId: 'reg',
        baseTextEli: 'DU/2018/1',
        amendments: [
          {
            eli: 'DU/2024/9',
            entryIntoForce: '2024-02-01',
            noTextChange: 'amends another act',
            changes: [],
          },
        ],
      },
      { texts: new Map() },
      source,
    )
    expect(result.chunks).toEqual(index().chunks)
    expect(result.pendingAmendments.map((a) => a.eli)).toEqual(['DU/2027/1'])
  })

  test('normalizeLegal ignores line breaks, PDF hyphenation and quote styles', () => {
    expect(normalizeLegal('instruk-\ntor  „X” – Y')).toBe('instruktor "X" - Y')
  })
})
