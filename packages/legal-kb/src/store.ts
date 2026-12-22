import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { LegalSearchIndex } from './search.js'
import type { ActIndex } from './types.js'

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

export function writeActIndex(dataDir: string, index: ActIndex): void {
  fs.mkdirSync(dataDir, { recursive: true })
  // Stable formatting keeps git diffs of the index readable.
  fs.writeFileSync(indexPath(dataDir, index.act.sourceId), `${JSON.stringify(index, null, 1)}\n`)
}

/** Everything a consumer (agent, MCP server) needs: acts metadata plus a search index. */
export interface LegalKnowledgeBase {
  acts: ActIndex[]
  index: LegalSearchIndex
}

export function loadKnowledgeBase(dataDir: string = DEFAULT_DATA_DIR): LegalKnowledgeBase {
  const files = fs.existsSync(dataDir)
    ? fs.readdirSync(dataDir).filter((f) => f.endsWith('.json'))
    : []
  const acts = files
    .map((file) => readActIndex(dataDir, path.basename(file, '.json')))
    .filter((act): act is ActIndex => act !== undefined)
  return { acts, index: new LegalSearchIndex(acts.flatMap((act) => act.chunks)) }
}
