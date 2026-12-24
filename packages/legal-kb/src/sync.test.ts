import { describe, expect, test } from 'bun:test'
import { type EliAct, EliClient } from './eli.js'
import { buildActIndex, diffIndex } from './sync.js'
import type { LegalSource } from './types.js'

const source: LegalSource = {
  id: 'ukp',
  eli: 'DU/2011/151',
  title: 'Ustawa o kierujących pojazdami',
  citeName: 'ustawy o kierujących pojazdami',
  unit: 'art',
}

const ACTS: Record<string, EliAct> = {
  'DU/2011/151': {
    ELI: 'DU/2011/151',
    title: 'Ustawa z dnia 5 stycznia 2011 r. o kierujących pojazdami',
    status: 'akt posiada tekst jednolity',
    announcementDate: '2011-02-10',
    references: {
      // Unsorted on purpose; 2025/1226 must win over 2025/155 (numeric, not lexical order).
      'Inf. o tekście jednolitym': [
        { id: 'DU/2025/155' },
        { id: 'DU/2025/1226' },
        { id: 'DU/2024/1210' },
      ],
      'Akty zmieniające': [
        { id: 'DU/2025/769', date: '2025-07-13' },
        { id: 'DU/2025/700', date: '2025-09-01' },
        { id: 'DU/2026/982', date: '2026-08-06' },
      ],
    },
  },
  'DU/2025/1226': {
    ELI: 'DU/2025/1226',
    title: 'Obwieszczenie',
    status: 'obowiązujący',
    announcementDate: '2025-09-05',
  },
  'DU/2025/769': {
    ELI: 'DU/2025/769',
    title: 'Deregulacja',
    status: 'obowiązujący',
    announcementDate: '2025-06-12',
  },
  // Effective after the cut-off but announced before it: already in the consolidated text.
  'DU/2025/700': {
    ELI: 'DU/2025/700',
    title: 'Zmiana A',
    status: 'obowiązujący',
    announcementDate: '2025-05-01',
  },
  'DU/2026/982': {
    ELI: 'DU/2026/982',
    title: 'Zmiana B',
    status: 'obowiązujący',
    announcementDate: '2026-07-01',
    entryIntoForce: '2026-08-06',
  },
}

const TEXT = [
  'oraz zmian wynikających z przepisów ogłoszonych przed dniem 26 sierpnia 2025 r.',
  'Załącznik do obwieszczenia',
  'Art. 1. 1. Ustawa określa zasady.',
  '2. Druga reguła.',
].join('\n')

function fakeClient(requested: string[]) {
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = String(input)
    requested.push(url)
    const eli = /acts\/(.+?)(\/text\.pdf)?$/.exec(url)?.[1] ?? ''
    if (url.endsWith('/text.pdf')) return new Response(new Uint8Array([1, 2, 3]))
    const act = ACTS[eli]
    return act ? Response.json(act) : new Response('not found', { status: 404 })
  }) as typeof fetch
  return new EliClient({ fetch: fetchImpl, retries: 0 })
}

describe('buildActIndex', () => {
  test('indexes the newest consolidated text and lists only amendments missing from it', async () => {
    const requested: string[] = []
    const index = await buildActIndex(
      fakeClient(requested),
      source,
      async () => TEXT,
      () => new Date('2026-12-21T00:00:00Z'),
    )

    expect(index.act.textEli).toBe('DU/2025/1226')
    expect(index.act.textKind).toBe('consolidated')
    expect(index.act.legalStateDate).toBe('2025-08-26')
    expect(index.act.sourceUrl).toBe('https://api.sejm.gov.pl/eli/acts/DU/2025/1226/text.pdf')
    expect(index.chunks.map((c) => c.id)).toEqual(['ukp-art-1-ust1', 'ukp-art-1-ust2'])
    expect(index.pendingAmendments).toEqual([
      {
        eli: 'DU/2026/982',
        title: 'Zmiana B',
        announcementDate: '2026-07-01',
        entryIntoForce: '2026-08-06',
        url: 'https://api.sejm.gov.pl/eli/acts/DU/2026/982/text.pdf',
      },
    ])
    // The in-force pre-filter avoids fetching DU/2025/769 at all.
    expect(requested.some((u) => u.endsWith('DU/2025/769'))).toBe(false)
  })

  test('falls back to the original text when no consolidated text exists', async () => {
    const { 'Inf. o tekście jednolitym': _, ...refs } = ACTS['DU/2011/151']?.references ?? {}
    ACTS['DU/2011/151'] = { ...(ACTS['DU/2011/151'] as EliAct), references: refs }
    const index = await buildActIndex(fakeClient([]), source, async () => 'Art. 1. Treść.')

    expect(index.act.textEli).toBe('DU/2011/151')
    expect(index.act.textKind).toBe('original')
    expect(index.act.legalStateDate).toBe('2011-02-10')
    expect(index.pendingAmendments.map((a) => a.eli)).toEqual([
      'DU/2025/769',
      'DU/2025/700',
      'DU/2026/982',
    ])
  })

  test('prefers the unified text and lists only amendments it has not merged or that are not in force', async () => {
    const acts: Record<string, EliAct> = {
      'DU/1997/602': {
        ELI: 'DU/1997/602',
        title: 'Prawo o ruchu drogowym',
        status: 'akt posiada tekst jednolity',
        announcementDate: '1997-08-12',
        texts: [
          { type: 'O', fileName: 'D19970602.pdf' },
          { type: 'U', fileName: 'D19970602Lj.pdf' },
        ],
        references: {
          'Inf. o tekście jednolitym': [{ id: 'DU/2024/1251' }],
          'Akty zmieniające': [
            { id: 'DU/2023/1', date: '2023-05-01' }, // inside the consolidated text: not even fetched
            { id: 'DU/2025/820', date: '2025-07-25' }, // merged
            { id: 'DU/2026/875', date: '2027-01-01' }, // merged into the basis, but not in force yet
            { id: 'DU/2026/1700', date: '2027-02-01' }, // published after the unified text
          ],
        },
      },
      'DU/2024/1251': {
        ELI: 'DU/2024/1251',
        title: 'Obwieszczenie',
        status: 'obowiązujący',
        announcementDate: '2024-07-25',
      },
      'DU/2025/820': {
        ELI: 'DU/2025/820',
        title: 'Zmiana 820',
        status: 'obowiązujący',
        announcementDate: '2025-06-20',
      },
      'DU/2026/875': {
        ELI: 'DU/2026/875',
        title: 'Zmiana 875',
        status: 'obowiązujący',
        announcementDate: '2026-06-01',
        entryIntoForce: '2027-01-01',
      },
      'DU/2026/1700': {
        ELI: 'DU/2026/1700',
        title: 'Zmiana 1700',
        status: 'obowiązujący',
        announcementDate: '2026-12-30',
        entryIntoForce: '2027-02-01',
      },
    }
    const requested: string[] = []
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input)
      requested.push(url)
      if (url.endsWith('/text/U/D19970602Lj.pdf')) return new Response(new Uint8Array([85]))
      if (url.endsWith('.pdf')) return new Response(new Uint8Array([1]))
      const act = acts[/acts\/(.+)$/.exec(url)?.[1] ?? '']
      return act ? Response.json(act) : new Response('not found', { status: 404 })
    }) as typeof fetch
    const unifiedRaw = [
      '',
      '©Kancelaria Sejmu  s. 1/323 ',
      ' ',
      '2026-12-22 ',
      'Art. 1. 1. Ustawa określa zasady ruchu.',
      '',
      'Opracowano    na ',
      'podstawie: t.j. ',
      'Dz.  U.  z  2024  r. ',
      'poz.  1251,  z  2025 ',
      'r.  poz.  820,  z   2026   r. ',
      'poz.  875. ',
      '',
      '©Kancelaria Sejmu  s. 2/323 ',
      ' ',
      '2026-12-22 ',
      '2. Druga reguła.',
      '[3. Wiek wynosi 21 lat.]',
      '<3. Wiek wynosi 18 lat, o ile ',
      'spełniono warunek.>',
      'Nowe   brzmienie ',
      'ust. 3 w art. 1 ',
      'wejdzie w życie z ',
      'dn.   1.01.2027   r. ',
      '(Dz.  U.  z  2026  r. ',
      'poz. 875). ',
    ].join('\n')
    const prd: LegalSource = {
      id: 'prd',
      eli: 'DU/1997/602',
      title: 'PoRD',
      citeName: 'ustawy – Prawo o ruchu drogowym',
      unit: 'art',
    }

    const index = await buildActIndex(
      new EliClient({ fetch: fetchImpl, retries: 0 }),
      prd,
      async (pdf) => (pdf[0] === 85 ? unifiedRaw : 'Art. 1. Stary tekst.'),
    )

    expect(index.act.textKind).toBe('unified')
    expect(index.act.textEli).toBe('DU/1997/602')
    expect(index.act.legalStateDate).toBe('2026-12-22')
    expect(index.act.sourceUrl).toBe(
      'https://api.sejm.gov.pl/eli/acts/DU/1997/602/text/U/D19970602Lj.pdf',
    )
    // Page headers, dates, the basis note and margin notes never leak into the provisions,
    // and a pending change keeps its current [wording] instead of the future <wording>.
    expect(index.chunks.map((c) => c.text)).toEqual([
      'Ustawa określa zasady ruchu.',
      'Druga reguła.',
      'Wiek wynosi 21 lat.',
    ])
    expect(index.pendingAmendments.map((a) => a.eli)).toEqual(['DU/2026/875', 'DU/2026/1700'])
    expect(requested.some((u) => u.endsWith('DU/2023/1'))).toBe(false)
  })
})

describe('diffIndex', () => {
  const base = {
    schemaVersion: 1 as const,
    act: {
      sourceId: 'ukp',
      baseEli: 'DU/2011/151',
      title: 't',
      textEli: 'DU/2025/1226',
      textKind: 'consolidated' as const,
      legalStateDate: '2025-08-26',
      sourceUrl: 'u',
      fetchedAt: '2026-01-01',
    },
    pendingAmendments: [],
    chunks: [],
  }

  test('classifies changes', () => {
    expect(diffIndex(undefined, base).kind).toBe('new')
    expect(diffIndex(base, { ...base, act: { ...base.act, fetchedAt: '2026-02-02' } }).kind).toBe(
      'unchanged',
    )
    expect(diffIndex(base, { ...base, act: { ...base.act, textEli: 'DU/2026/1' } }).kind).toBe(
      'new-text',
    )
    // A new edition of a unified text keeps the ELI and changes only the date.
    const unified = { ...base, act: { ...base.act, textKind: 'unified' as const } }
    expect(
      diffIndex(unified, { ...unified, act: { ...unified.act, legalStateDate: '2026-12-22' } })
        .kind,
    ).toBe('new-text')
    const amendment = {
      eli: 'DU/2026/2',
      title: 'x',
      announcementDate: null,
      entryIntoForce: null,
      url: 'u',
    }
    expect(diffIndex(base, { ...base, pendingAmendments: [amendment] }).kind).toBe('amendments')
    const chunk = {
      id: 'c',
      sourceId: 'ukp',
      kind: 'art' as const,
      number: '1',
      text: 't',
      citation: 'art. 1',
    }
    expect(diffIndex(base, { ...base, chunks: [chunk] }).kind).toBe('reparsed')
  })
})

describe('EliClient', () => {
  test('retries server errors but not client errors', async () => {
    let calls = 0
    const flaky = (async () => {
      calls++
      return calls < 2 ? new Response('busy', { status: 503 }) : Response.json(ACTS['DU/2025/1226'])
    }) as unknown as typeof fetch
    const act = await new EliClient({ fetch: flaky, retries: 2 }).getAct('DU/2025/1226')
    expect(act.ELI).toBe('DU/2025/1226')
    expect(calls).toBe(2)

    calls = 0
    const missing = (async () => {
      calls++
      return new Response('nope', { status: 404 })
    }) as unknown as typeof fetch
    await expect(new EliClient({ fetch: missing, retries: 2 }).getAct('DU/2099/1')).rejects.toThrow(
      'HTTP 404',
    )
    expect(calls).toBe(1)
  })

  test('rejects malformed ELI ids before any request', async () => {
    await expect(new EliClient().getAct('../../etc')).rejects.toThrow('Invalid ELI id')
  })
})
