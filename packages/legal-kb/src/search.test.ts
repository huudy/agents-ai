import { describe, expect, test } from 'bun:test'
import { LegalSearchIndex, tokenize } from './search.js'
import type { LegalChunk } from './types.js'

const chunk = (
  id: string,
  sourceId: string,
  number: string,
  text: string,
  chapter?: string,
): LegalChunk => ({
  id,
  sourceId,
  kind: 'art',
  number,
  text,
  citation: `art. ${number}`,
  ...(chapter !== undefined && { chapter }),
})

const chunks = [
  chunk(
    'a1',
    'ukp',
    '8',
    'Wymagany minimalny wiek do kierowania pojazdami wynosi 18 lat dla prawa jazdy kategorii B.',
  ),
  chunk(
    'a2',
    'ukp',
    '33',
    'Instruktorem jest osoba, która posiada prawo jazdy kategorii B co najmniej przez okres 2 lat.',
  ),
  chunk(
    'a3',
    'ukp',
    '33',
    'Instruktor jest obowiązany uczestniczyć w warsztatach.',
    'Rozdział 6 Instruktorzy',
  ),
  chunk('a4', 'prd', '20', 'Dopuszczalna prędkość pojazdu na obszarze zabudowanym wynosi 50 km/h.'),
]
const index = new LegalSearchIndex(chunks)

describe('tokenize', () => {
  test('lowercases, drops stopwords and stems inflected Polish forms to a shared prefix', () => {
    expect(tokenize('Instruktorem jest osoba')).toEqual(['instru', 'osob'])
    expect(tokenize('prawa')).toEqual(tokenize('prawo'))
    expect(tokenize('instruktora')).toEqual(tokenize('instruktorzy'))
  })

  test('keeps licence categories such as B+E as one token', () => {
    expect(tokenize('kategorii B+E')).toEqual(['katego', 'b+e'])
  })
})

describe('LegalSearchIndex', () => {
  test('ranks the chunk matching inflected query terms first', () => {
    const [top] = index.search('ile lat prawa jazdy musi mieć instruktor')
    expect(top?.chunk.id).toBe('a2')
  })

  test('uses chapter titles as extra context', () => {
    const hits = index.search('instruktorzy warsztaty')
    expect(hits[0]?.chunk.id).toBe('a3')
  })

  test('filters by source and respects the limit', () => {
    const hits = index.search('prędkość pojazdu kategorii B', { sourceIds: ['prd'], limit: 1 })
    expect(hits.map((h) => h.chunk.id)).toEqual(['a4'])
  })

  test('filters by article number', () => {
    const hits = index.search('instruktor prawo jazdy', { number: '8' })
    expect(hits.every((h) => h.chunk.number === '8')).toBe(true)
    expect(hits.length).toBeGreaterThan(0)
  })

  test('returns nothing for queries made only of stopwords or unknown words', () => {
    expect(index.search('i w z')).toEqual([])
    expect(index.search('kosmonauta')).toEqual([])
  })

  test('getUnit returns all chunks of one article', () => {
    expect(index.getUnit('ukp', '33').map((c) => c.id)).toEqual(['a2', 'a3'])
  })
})
