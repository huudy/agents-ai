import { describe, expect, test } from 'bun:test'
import {
  cleanPdfText,
  compareUnitNumbers,
  currentWording,
  parseAct,
  parseLegalStateDate,
  parseUnifiedHeader,
  selectCurrentVersions,
} from './parse.js'
import type { LegalSource } from './types.js'

const statute: LegalSource = {
  id: 'ukp',
  eli: 'DU/2011/151',
  title: 'Ustawa o kierujących pojazdami',
  citeName: 'ustawy o kierujących pojazdami',
  unit: 'art',
}
const regulation: LegalSource = {
  ...statute,
  id: 'rozp',
  citeName: 'rozporządzenia X',
  unit: 'par',
}

// Shapes copied from real pdf-parse output of Dz.U. 2025 poz. 1226.
const RAW_CONSOLIDATED = [
  'DZIENNIK USTAW ',
  'O B W I E S Z C Z E N I E ',
  'oraz zmian wynikających z przepisów ogłoszonych przed dniem 26 sierpnia 2025 r. ',
  'Art. 31. „2. Do wszczętych postępowań stosuje się przepisy dotychczasowe.” ',
  '  ',
  'Dziennik Ustaw – 3 – Poz. 1226 ',
  'Załącznik do obwieszczenia Marszałka Sejmu ',
  'Rozdział 1 ',
  'Przepisy ogólne ',
  'Art. 1. 1. Ustawa określa zasady kierowania pojazdami. ',
  '2. Ustawy nie stosuje się do kierujących rowerem. ',
  ' ',
  '1)',
  ' Niniejsza ustawa wdraża dyrektywę 2006/126/WE. ',
  '  ',
  'Dziennik Ustaw – 4 – Poz. 1226 ',
  'Art. 2. (uchylony) ',
  'Rozdział 6 ',
  'Instruktorzy i wykładowcy ',
  'Art. 33. 1. Instruktorem jest osoba, która: ',
  '1) (uchylony) ',
  '2) posiada prawo jazdy kategorii B co najmniej przez okres 2 lat, naj-',
  'mniej od dnia egzaminu; ',
  '2)',
  '2)',
  ' posiada ważne orzeczenie lekarskie. ',
  '3.',
  '8)',
  ' Instruktor prowadzi zajęcia w ośrodku szkolenia ',
  'w art. 4 ust. ',
  '2. stosuje się odpowiednio. ',
  '4. (uchylony)',
  'Art. 33a. Instruktor ma obowiązek doskonalenia zawodowego',
  '50)',
  '; ',
].join('\n')

describe('cleanPdfText', () => {
  const clean = cleanPdfText(RAW_CONSOLIDATED)

  test('removes page headers, blank lines and footnote bodies', () => {
    expect(clean).not.toContain('Dziennik Ustaw –')
    expect(clean).not.toContain('dyrektywę 2006/126/WE')
    expect(clean.split('\n').every((line) => line.trim() !== '')).toBe(true)
  })

  test('joins words hyphenated across lines', () => {
    expect(clean).toContain('najmniej od dnia egzaminu')
  })

  test('drops superscript references and reattaches text to its label', () => {
    expect(clean).toContain('2) posiada ważne orzeczenie lekarskie.')
    expect(clean).toContain('3. Instruktor prowadzi zajęcia')
    expect(clean).toContain('doskonalenia zawodowego;')
    expect(clean).not.toMatch(/^\d+\)$/m)
  })
})

describe('parseAct', () => {
  const chunks = parseAct(cleanPdfText(RAW_CONSOLIDATED), statute)

  test('skips the announcement preamble and repealed units', () => {
    expect(chunks.some((c) => c.number === '31')).toBe(false)
    expect(chunks.some((c) => c.number === '2')).toBe(false)
    expect(chunks.some((c) => c.id === 'ukp-art-33-ust4')).toBe(false)
  })

  test('splits articles into ustępy with citations and chapters', () => {
    expect(chunks.map((c) => c.id)).toEqual([
      'ukp-art-1-ust1',
      'ukp-art-1-ust2',
      'ukp-art-33-ust1',
      'ukp-art-33-ust3',
      'ukp-art-33a',
    ])
    const art33 = chunks.find((c) => c.id === 'ukp-art-33-ust1')
    expect(art33?.citation).toBe('art. 33 ust. 1 ustawy o kierujących pojazdami')
    expect(art33?.chapter).toBe('Rozdział 6 Instruktorzy i wykładowcy')
    expect(art33?.text).toContain('co najmniej przez okres 2 lat')
  })

  test('does not treat a wrapped line starting with "2." as a new ustęp', () => {
    const ust3 = chunks.find((c) => c.id === 'ukp-art-33-ust3')
    expect(ust3?.text).toContain('w art. 4 ust.\n2. stosuje się odpowiednio.')
  })

  test('parses § units and annexes of regulations', () => {
    const text = [
      'ROZPORZĄDZENIE',
      '§ 1. Rozporządzenie określa program szkolenia.',
      '§ 2. 1. Szkolenie obejmuje zajęcia teoretyczne.',
      '2. Szkolenie obejmuje zajęcia praktyczne.',
      'Załącznik nr 1 do rozporządzenia Ministra Infrastruktury',
      'PROGRAM SZKOLENIA',
      '§ 7. To nie jest paragraf rozporządzenia, tylko tekst załącznika.',
    ].join('\n')
    const parsed = parseAct(text, regulation)
    expect(parsed.map((c) => c.id)).toEqual([
      'rozp-par-1',
      'rozp-par-2-ust1',
      'rozp-par-2-ust2',
      'rozp-annex-1',
    ])
    expect(parsed[1]?.citation).toBe('§ 2 ust. 1 rozporządzenia X')
    expect(parsed[3]?.citation).toBe('załącznik nr 1 do rozporządzenia X')
    expect(parsed[3]?.text).toContain('§ 7. To nie jest paragraf')
  })

  test('detects bare "Załącznik nr N" headings and merges repeated labels', () => {
    const text = [
      '§ 1. Program określa załącznik nr 1 do rozporządzenia.',
      'Załączniki do rozporządzenia Ministra Infrastruktury',
      'z dnia 24 listopada 2023 r. (Dz. U. poz. 2659)',
      'Załącznik nr 1',
      'ZADANIA EGZAMINACYJNE',
      'Załącznik nr 1',
      'Zadania egzaminacyjne i kryteria oceny',
      'Załącznik nr 2',
      'WZÓR WNIOSKU',
    ].join('\n')
    const parsed = parseAct(text, regulation)
    expect(parsed.map((c) => c.id)).toEqual(['rozp-par-1', 'rozp-annex-1', 'rozp-annex-2'])
    // The plural heading closes § 1 instead of being appended to it.
    expect(parsed[0]?.text).toBe('Program określa załącznik nr 1 do rozporządzenia.')
    expect(parsed[1]?.text).toContain('Zadania egzaminacyjne i kryteria oceny')
  })

  test('splits articles of codes into § paragraphs with "art. N § M" citations', () => {
    const code: LegalSource = { ...statute, id: 'op', citeName: 'ustawy – Ordynacja podatkowa' }
    const text = [
      'DZIAŁ I',
      'Przepisy ogólne',
      'Art. 1. Ustawa normuje zobowiązania podatkowe.',
      'Art. 2. § 1. Przepisy ustawy stosuje się do podatków.',
      '§ 2. Przepisy działu III stosuje się także do opłat.',
      '§ 3. (uchylony)',
      'Art. 3. 1. Ustęp w artykule kodeksu bez paragrafów.',
    ].join('\n')
    const parsed = parseAct(text, code)
    expect(parsed.map((c) => c.id)).toEqual([
      'op-art-1',
      'op-art-2-par1',
      'op-art-2-par2',
      'op-art-3-ust1',
    ])
    expect(parsed[1]).toMatchObject({
      paragraph: '1',
      paragraphStyle: 'par',
      chapter: 'DZIAŁ I Przepisy ogólne',
    })
    expect(parsed[2]?.citation).toBe('art. 2 § 2 ustawy – Ordynacja podatkowa')
    expect(parsed[3]?.citation).toBe('art. 3 ust. 1 ustawy – Ordynacja podatkowa')
  })

  test('skips repealed units, repealed ranges and letter-suffixed headings', () => {
    const text = [
      'Art. 1. Treść.',
      'Art. 25a. (uchylony)',
      'Rozdział 5b',
      'Opodatkowanie dochodów nieznajdujących pokrycia w ujawnionych źródłach',
      'lub pochodzących ze źródeł nieujawnionych',
      'Art. 45d. (uchylony)',
      'Art. 46–51. (pominięte)',
      'DZIAŁ XA',
      'Odpowiedzialność podatkowa nabywcy',
      'Art. 105a. 1. Nabywca odpowiada solidarnie.',
    ].join('\n')
    const parsed = parseAct(text, statute)
    expect(parsed.map((c) => c.id)).toEqual(['ukp-art-1', 'ukp-art-105a-ust1'])
    expect(parsed[1]?.chapter).toBe('DZIAŁ XA Odpowiedzialność podatkowa nabywcy')
  })

  test('splits long ustępy only at point boundaries', () => {
    const points = Array.from({ length: 40 }, (_, i) => `${i + 1}) ${'warunek '.repeat(12)}`)
    const text = ['Art. 1. 1. Wymagania:', ...points].join('\n')
    const parsed = parseAct(text, statute)
    expect(parsed.length).toBeGreaterThan(1)
    expect(parsed.every((c) => c.citation === 'art. 1 ust. 1 ustawy o kierujących pojazdami')).toBe(
      true,
    )
    expect(parsed.slice(1).every((c) => /^\d+\) /.test(c.text))).toBe(true)
  })

  test('fails loudly when no first unit is found', () => {
    expect(() => parseAct('Brak treści', statute)).toThrow('No "Art. 1." found')
  })
})

describe('helpers', () => {
  test('parseLegalStateDate reads the consolidated text cut-off', () => {
    expect(parseLegalStateDate(cleanPdfText(RAW_CONSOLIDATED))).toBe('2025-08-26')
    expect(parseLegalStateDate('bez daty')).toBeUndefined()
  })

  test('compareUnitNumbers follows statute order', () => {
    const order = ['80', '80b', '80c', '80ca', '80cc', '80d', '81']
    const shuffled = [...order].reverse().sort(compareUnitNumbers)
    expect(shuffled).toEqual(order)
  })
})

describe('unified text (tekst ujednolicony)', () => {
  test('currentWording keeps [current] wording and drops <future> wording, also when "<" was lost', () => {
    const text = [
      'Art. 53. 1. Pojazdem uprzywilejowanym może być:',
      '[12) jednostki – na podstawie zezwolenia.]',
      '<12) jednostki – na podstawie nowego zezwolenia.>',
      'Art. 53a. Dopuszcza się poruszanie po pasach',
      'dla autobusów.>',
      'Art. 54. 1. Pojazd wysyła sygnały.',
      'Art. 91.',
      '>1. Okres próbny trwa 2 lata.',
      'Art. 92. >1. Kierowca ma obowiązek.',
      '[3.',
      'System zapewnia funkcje.]',
    ].join('\n')
    expect(currentWording(text)).toBe(
      [
        'Art. 53. 1. Pojazdem uprzywilejowanym może być:',
        '12) jednostki – na podstawie zezwolenia.',
        'Art. 54. 1. Pojazd wysyła sygnały.',
        'Art. 91. 1. Okres próbny trwa 2 lata.',
        'Art. 92. 1. Kierowca ma obowiązek.',
        '3. System zapewnia funkcje.',
      ].join('\n'),
    )
  })

  test('cleanPdfText drops a footnote continued from the previous page', () => {
    const raw = [
      '©Kancelaria Sejmu  s. 7/9 ',
      '2026-12-22 ',
      '1) zasady współpracy w zakresie: ',
      ' ',
      'porozumieniu  z  ministrem  na  podstawie  art.  12  ustawy ',
      'wymienionej jako pierwsza w odnośniku 10 ogłasza komunikat. ',
      '13)',
      ' W tym brzmieniu obowiązuje do wejścia w życie zmiany. ',
      '',
      '©Kancelaria Sejmu  s. 8/9 ',
      '2026-12-22 ',
      'a) wydawania dowodów, ',
    ].join('\n')
    expect(cleanPdfText(raw)).toBe('1) zasady współpracy w zakresie:\na) wydawania dowodów,')
  })

  test('parseUnifiedHeader reads the edition date and the acts merged into the text', () => {
    const raw =
      '©Kancelaria Sejmu  s. 1/9 \n \n2026-12-22 \nArt. 1.\nOpracowano    na \npodstawie: t.j. \nDz.  U.  z  2024  r. \npoz.  1251,  z  2025 \nr.  poz.  820,  1006. \n\n©Kancelaria Sejmu  s. 2/9 '
    expect(parseUnifiedHeader(raw)).toEqual({
      stateDate: '2026-12-22',
      basis: ['DU/2024/1251', 'DU/2025/820', 'DU/2025/1006'],
    })
    expect(parseUnifiedHeader('Art. 1. Bez nagłówka.')).toBeUndefined()
  })

  test('a reference number wrapped to its own line does not start a new ustęp', () => {
    const raw = [
      '2) 80 m – jeżeli kieruje pojazdem niewymienionym w pkt ',
      '1. ',
      '5. Organ zarządzający ruchem może zmienić odstęp. ',
    ].join('\n')
    expect(cleanPdfText(raw)).toBe(
      '2) 80 m – jeżeli kieruje pojazdem niewymienionym w pkt 1.\n5. Organ zarządzający ruchem może zmienić odstęp.',
    )
  })

  test('selectCurrentVersions keeps the wording in force and drops footnote bodies', () => {
    const lines = [
      '§ 6. 1.',
      '7)',
      ' Osoba informuje ośrodek o numerze w systemie teleinformatycznym.',
      '1.',
      '8)',
      ' Osoba informuje ośrodek o numerze w centralnej ewidencji kierowców.',
      '2. Ośrodek sprawdza warunki.',
      '3.',
      '9)',
      ' Karty niszczy się po 5 latach.',
      '4)',
      '   Przez § 1 pkt 1 rozporządzenia zmieniającego, które wejdzie w życie z dniem wdrożenia rozwiązań technicznych.',
      '7)',
      '  W tym brzmieniu obowiązuje do wejścia w życie zmiany, o której mowa w odnośniku 8.',
      '8)',
      '  Ze zmianą wprowadzoną przez § 1 pkt 5 rozporządzenia, o którym mowa w odnośniku 4.',
      '9)',
      '  Dodany przez § 1 pkt 9 rozporządzenia, o którym mowa w odnośniku 4; wszedł w życie z dniem 31 paździer-',
      'nika 2016 r.',
    ]
    // Footnote 7: current wording. Footnote 8: future wording (via footnote 4, not in force yet).
    // Footnote 9: in force since 2016 despite pointing at footnote 4 (and its date is hyphenated).
    expect(selectCurrentVersions(lines, new Date('2026-12-24'))).toEqual([
      '§ 6. 1.',
      '7)',
      ' Osoba informuje ośrodek o numerze w systemie teleinformatycznym.',
      '2. Ośrodek sprawdza warunki.',
      '3.',
      '9)',
      ' Karty niszczy się po 5 latach.',
    ])
  })
})
