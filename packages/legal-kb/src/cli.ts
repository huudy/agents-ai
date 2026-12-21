#!/usr/bin/env bun
/**
 * legal-kb CLI
 *   bun run packages/legal-kb/src/cli.ts sync [--only ukp,prd] [--data dir]
 *   bun run packages/legal-kb/src/cli.ts search "<question>" [--limit 5]
 *
 * `sync` exits 0 and prints a changelog line per act; GitHub Actions turns changes into a PR.
 */
import fs from 'node:fs'
import path from 'node:path'
import { EliClient } from './eli.js'
import { DRIVING_SOURCES } from './sources.js'
import { DEFAULT_DATA_DIR, loadKnowledgeBase, readActIndex, writeActIndex } from './store.js'
import { buildActIndex, diffIndex } from './sync.js'

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function sync(dataDir: string): Promise<void> {
  const only = flag('only')?.split(',')
  const sources = DRIVING_SOURCES.filter((s) => !only || only.includes(s.id))
  const client = new EliClient()
  const changes: string[] = []
  let failures = 0

  for (const source of sources) {
    try {
      const next = await buildActIndex(client, source)
      const change = diffIndex(readActIndex(dataDir, source.id), next)
      // Rewrite only on a real change so unchanged syncs produce an empty git diff.
      if (change.kind !== 'unchanged') writeActIndex(dataDir, next)
      console.log(
        `${change.summary} [${next.chunks.length} chunks, ${next.pendingAmendments.length} pending amendments]`,
      )
      if (change.kind !== 'unchanged') changes.push(change.summary)
    } catch (error) {
      failures++
      console.error(
        `${source.id}: sync failed: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  if (changes.length > 0) {
    const changelog = path.join(dataDir, 'CHANGELOG.md')
    const previous = fs.existsSync(changelog)
      ? fs.readFileSync(changelog, 'utf8')
      : '# Legal index changelog\n'
    const [header = '', ...rest] = previous.split('\n')
    const entry = `\n## ${new Date().toISOString().slice(0, 10)}\n${changes.map((c) => `- ${c}`).join('\n')}\n`
    fs.writeFileSync(changelog, [header, entry, ...rest].join('\n'))
  }
  if (failures > 0) process.exitCode = 1
}

function search(dataDir: string): void {
  const query = process.argv[3]
  if (!query) throw new Error('Usage: cli.ts search "<question>"')
  const { index, acts } = loadKnowledgeBase(dataDir)
  const limit = Number(flag('limit') ?? 5)
  for (const hit of index.search(query, { limit })) {
    const act = acts.find((a) => a.act.sourceId === hit.chunk.sourceId)
    console.log(
      `\n[${hit.score.toFixed(2)}] ${hit.chunk.citation} (stan prawny ${act?.act.legalStateDate})`,
    )
    console.log(hit.chunk.text.slice(0, 400))
  }
}

const command = process.argv[2]
const dataDir = flag('data') ?? DEFAULT_DATA_DIR
if (command === 'sync') await sync(dataDir)
else if (command === 'search') search(dataDir)
else {
  console.error('Usage: cli.ts sync [--only ids] | search "<question>"')
  process.exitCode = 2
}
