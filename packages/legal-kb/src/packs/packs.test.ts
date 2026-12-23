import { describe, expect, test } from 'bun:test'
import { PACKS, getPack, sourcesOf } from './index.js'

describe('packs', () => {
  test('source ids are unique across packs (they name the index files)', () => {
    const ids = sourcesOf().map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  test('every source has a valid ELI id and at least one alias', () => {
    for (const source of sourcesOf()) {
      expect(source.eli).toMatch(/^DU\/\d{4}\/\d+$/)
      expect(source.aliases?.length ?? 0).toBeGreaterThan(0)
    }
  })

  test('getPack finds packs and rejects unknown ids', () => {
    expect(getPack('tax').sources.map((s) => s.id)).toContain('pit')
    expect(() => getPack('nope')).toThrow('Unknown pack')
    expect(PACKS.map((p) => p.id)).toEqual(['driving', 'tax'])
  })
})
