import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AmendmentFile } from './amend.js'
import { PACKS } from './packs/index.js'
import { LegalSearchIndex } from './search.js'
import type { ActIndex, LegalSource } from './types.js'

/** Default location of the versioned index files shipped with the package. */
export const DEFAULT_DATA_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'data',
)

export function indexPath(dataDir: string, sourceId: string): string {
  return path.join(dataDir, `${sourceId}.json`)
}

export function readActIndex(dataDir: string, sourceId: string): ActIndex | undefined {
  const file = indexPath(dataDir, sourceId)
  if (!fs.existsSync(file)) return undefined
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as ActIndex
  if (parsed.schemaVersion !== 1) throw new Error(`Unsupported index schema in ${file}`)
  return parsed
}

/** Hand-checked amendments merged into an act that has no unified text: `<sourceId>.amendments.json`. */
export function readAmendmentFile(dataDir: string, sourceId: string): AmendmentFile | undefined {
  const file = path.join(dataDir, `${sourceId}.amendments.json`)
  if (!fs.existsSync(file)) return undefined
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as AmendmentFile
  if (parsed.schemaVersion !== 1 || parsed.sourceId !== sourceId)
    throw new Error(`Invalid amendment file ${file}`)
  return parsed
}

export function writeActIndex(dataDir: string, index: ActIndex): void {
  fs.mkdirSync(dataDir, { recursive: true })
  // Stable formatting keeps git diffs of the index readable.
  fs.writeFileSync(indexPath(dataDir, index.act.sourceId), `${JSON.stringify(index, null, 1)}\n`)
}

/** Index files of one pack live in `<dataDir>/<packId>/`. */
export function packDir(dataDir: string, packId: string): string {
  return path.join(dataDir, packId)
}

/** Everything a consumer (agent, MCP server) needs: acts metadata, their sources and a search index. */
export interface LegalKnowledgeBase {
  acts: ActIndex[]
  sources: LegalSource[]
  index: LegalSearchIndex
}

export interface LoadOptions {
  /** Limit to these packs (default: all packs) */
  packs?: string[]
}

/** Load the indexed acts of the selected packs. Acts not synced yet are skipped. */
export function loadKnowledgeBase(
  dataDir: string = DEFAULT_DATA_DIR,
  options: LoadOptions = {},
): LegalKnowledgeBase {
  const packs = PACKS.filter((p) => !options.packs || options.packs.includes(p.id))
  const acts = packs.flatMap((pack) =>
    pack.sources
      .map((source) => readActIndex(packDir(dataDir, pack.id), source.id))
      .filter((act): act is ActIndex => act !== undefined),
  )
  return {
    acts,
    sources: packs.flatMap((p) => p.sources),
    index: new LegalSearchIndex(acts.flatMap((act) => act.chunks)),
  }
}
