import { describe, expect, test } from 'bun:test'
import { sourcesOf } from './packs/index.js'
import { LegalSearchIndex } from './search.js'
import type { LegalChunk, LegalSource } from './types.js'
import {
  missingNumbers,
  parseBases,
  quoteSimilarity,
  resolveSourceId,
  verifyCitations,
} from './verify.js'

const sources: LegalSource[] = [
  {
    id: 'ukp',
    eli: 'DU/2011/151',
    title: 'u',
    citeName: 'ustawy o kierujących pojazdami',
    unit: 'art',
    aliases: [/kieruj[aą]c\w* pojazdami/i],
  },
  {
    id: 'prd',
    eli: 'DU/1997/602',
    title: 'p',
    citeName: 'ustawy – Prawo o ruchu drogowym',
    unit: 'art',
    aliases: [/ruchu drogowym/i],
  },
  {
    id: 'egzaminowanie',
    eli: 'DU/2023/2659',
    title: 'e',
    citeName: 'rozporządzenia w sprawie egzaminowania',
    unit: 'par',
    aliases: [/egzaminowani/i],
  },
]

const chunk = (
  sourceId: string,
  kind: LegalChunk['kind'],
  number: string,
  paragraph: string | undefined,
  text: string,
) => {
  const head = kind === 'par' ? `§ ${number}` : `art. ${number}`
  return {
    id: `${sourceId}-${number}-${paragraph ?? ''}`,
    sourceId,
    kind,
    number,
    ...(paragraph !== undefined && { paragraph }),
    text,
    citation: `${head}${paragraph ? ` ust. ${paragraph}` : ''} ${sources.find((s) => s.id === sourceId)?.citeName}`,
  }
}

const index = new LegalSearchIndex([
  chunk(
    'ukp',
    'art',
    '11',
    '1',
    'Prawo jazdy jest wydawane osobie, która:\n4) zdała egzamin państwowy wymagany do uzyskania prawa jazdy odpowiedniej kategorii;',
  ),
  chunk(
    'ukp',
    'art',
    '33',
    '1',
    'Instruktorem jest osoba, która:\n2) posiada prawo jazdy kategorii B co najmniej przez okres 2 lat;',
  ),
  chunk(
    'prd',
    'art',
    '11',
    '1',
    'Pieszy jest obowiązany korzystać z chodnika lub drogi dla pieszych, a w razie ich braku – z pobocza.',
  ),
  chunk(
    'egzaminowanie',
    'par',
    '19',
    '10',
    'Osoba egzaminowana uzyskuje pozytywny wynik w przypadku uzyskania co najmniej 68 punktów.',
  ),
  chunk(
    'egzaminowanie',
    'par',
    '19',
    '11',
    'Czas trwania części teoretycznej egzaminu wynosi 25 minut, a dla osoby, o której mowa w ust. 7, wynosi 40 minut.',
  ),
])

const verify = (basis: string) => verifyCitations(index, sources, { id: 'q1', basis })

describe('parseBases', () => {
  test('splits one field into several bases and drops trailing answer lines and comments', () => {
    const bases = parseBases(
      [
        'a) odpowiedź pierwsza;',
        'Podstawa prawna : Art. 33. 1. Ustawa o kierujących pojazdami',
        'Treść podstawy prawnej : Art. 33. 1. Instruktorem jest osoba, która posiada prawo jazdy.',
        'b) odpowiedź druga;',
        'Podstawa prawna : Art. 11. 1. Ustawa prawo o ruchu drogowym',
        'Treść podstawy prawnej : Pieszy jest obowiązany korzystać z chodnika.',
        'KOMETARZ : to nie jest część cytatu',
      ].join('\n'),
    )
    expect(bases).toHaveLength(2)
    expect(bases[0]).toMatchObject({
      number: '33',
      paragraph: '1',
      quote: 'Art. 33. 1. Instruktorem jest osoba, która posiada prawo jazdy.',
    })
    expect(bases[1]?.quote).toBe('Pieszy jest obowiązany korzystać z chodnika.')
  })

  test('understands "act name, art. N ust. M" and annex citations', () => {
    expect(
      parseBases('Podstawa prawna: ustawa o kierujących pojazdami, art. 8 ust. 1 pkt 3')[0],
    ).toMatchObject({
      kind: 'unit',
      number: '8',
      paragraph: '1',
    })
    expect(
      parseBases(
        'Podstawa prawna : Załącznik nr. 2, Tabela nr. 7 Rozporządzenie w sprawie egzaminowania',
      )[0],
    ).toMatchObject({
      kind: 'annex',
      number: '2',
    })
  })
})

describe('verifyCitations', () => {
  test('matches a quote that still reflects the current text', () => {
    const [v] = verify(
      'Podstawa prawna : Art. 33. 1. Ustawa o kierujących pojazdami\nTreść podstawy prawnej : Art. 33. 1. Instruktorem jest osoba, która: (…) 2) posiada prawo jazdy kategorii B co najmniej przez okres 2 lat;',
    )
    expect(v?.status).toBe('match')
  })

  test('flags a changed number even when the wording is almost the same', () => {
    const [v] = verify(
      'Podstawa prawna : Art. 33. 1. Ustawa o kierujących pojazdami\nTreść podstawy prawnej : Instruktorem jest osoba, która: (…) 2) posiada prawo jazdy kategorii B co najmniej przez okres 3 lat;',
    )
    expect(v?.status).toBe('minor-diff')
    expect(v?.numbersOnlyInQuote).toEqual(['3'])
  })

  test('detects a quote cited under the wrong act and suggests the right one', () => {
    const [v] = verify(
      'Podstawa prawna : Art. 11. 1. Ustawa prawo o ruchu drogowym\nTreść podstawy prawnej : Art. 11. 1. Prawo jazdy jest wydawane osobie, która: (…) 4) zdała egzamin państwowy wymagany do uzyskania prawa jazdy odpowiedniej kategorii;',
    )
    expect(v?.status).toBe('wrong-citation')
    expect(v?.suggestedCitation).toBe('art. 11 ust. 1 ustawy o kierujących pojazdami')
  })

  test('points at the renumbered ustęp when the text moved', () => {
    const [v] = verify(
      'Podstawa prawna : § 19. 10. Rozporządzenie w sprawie egzaminowania\nTreść podstawy prawnej : 10. Czas trwania części teoretycznej egzaminu państwowego wynosi 25 minut.',
    )
    expect(v?.status).toBe('changed')
    expect(v?.suggestedCitation).toBe('§ 19 ust. 11 rozporządzenia w sprawie egzaminowania')
  })

  test('reports missing units, unknown acts and unparseable bases', () => {
    expect(verify('Podstawa prawna : Art. 999. Ustawa o kierujących pojazdami')[0]?.status).toBe(
      'unit-not-found',
    )
    expect(verify('Podstawa prawna : Art. 162. Kodeks karny')[0]?.status).toBe('unsupported-act')
    expect(verify('Źródło: raport policji')[0]?.status).toBe('unparsed')
  })
})

describe('resolveSourceId and code paragraphs', () => {
  test('resolves act names through real pack aliases, preferring the most specific match', () => {
    const all = sourcesOf()
    expect(resolveSourceId('Ustawa prawo o ruchu drogowym', all)).toBe('prd')
    expect(resolveSourceId('Rozporządzenie w sprawie znaków i sygnałów drogowych', all)).toBe(
      'znaki',
    )
    expect(resolveSourceId('ustawa o podatku dochodowym od osób fizycznych', all)).toBe('pit')
    expect(resolveSourceId('Ordynacja podatkowa', all)).toBe('op')
    expect(resolveSourceId('Kodeks karny', all)).toBeUndefined()
  })

  test('parses a code citation with a § paragraph', () => {
    expect(parseBases('Podstawa prawna : Art. 70. § 1. Ordynacja podatkowa')[0]).toMatchObject({
      number: '70',
      paragraph: '1',
      actHint: 'Ordynacja podatkowa',
    })
  })
})

describe('similarity helpers', () => {
  test('quoteSimilarity ignores punctuation, dashes and skipped fragments', () => {
    const current =
      'Uczestnik ruchu jest obowiązany zachować ostrożność albo – gdy ustawa tego wymaga – szczególną ostrożność.'
    expect(
      quoteSimilarity(
        'Uczestnik ruchu jest obowiązany zachować ostrożność albo - gdy ustawa tego wymaga',
        current,
      ),
    ).toBe(1)
    expect(
      quoteSimilarity('Kierujący pojazdem jest obowiązany używać świateł mijania', current),
    ).toBe(0)
  })

  test('missingNumbers ignores labels and Dziennik Ustaw references', () => {
    expect(
      missingNumbers(
        'Art. 2. 54) masa (Dz. U. z 2021 r. poz. 162) wynosi 3,5 t',
        'masa wynosi 3,5 t',
      ),
    ).toEqual([])
    expect(missingNumbers('okres 3 lat', 'okres 2 lat')).toEqual(['3'])
  })
})
