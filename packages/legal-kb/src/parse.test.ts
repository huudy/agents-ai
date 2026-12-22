import { describe, expect, test } from 'bun:test'
import { cleanPdfText, compareUnitNumbers, parseAct, parseLegalStateDate } from './parse.js'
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
