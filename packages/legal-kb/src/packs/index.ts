import type { LegalPack, LegalSource } from '../types.js'
import { DRIVING_PACK } from './driving.js'
import { TAX_PACK } from './tax.js'

/** All domain packs. Source ids must be unique across packs (they name the index files). */
export const PACKS: LegalPack[] = [DRIVING_PACK, TAX_PACK]

export function getPack(id: string): LegalPack {
  const pack = PACKS.find((p) => p.id === id)
  if (!pack) throw new Error(`Unknown pack "${id}". Known: ${PACKS.map((p) => p.id).join(', ')}`)
  return pack
}

export function sourcesOf(packIds?: string[]): LegalSource[] {
  return PACKS.filter((p) => !packIds || packIds.includes(p.id)).flatMap((p) => p.sources)
}

export { DRIVING_PACK, TAX_PACK }
