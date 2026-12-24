#!/usr/bin/env bun
/**
 * legal-kb CLI
 *   bun run packages/legal-kb/src/cli.ts sync [--pack driving,tax] [--only ukp,pit] [--data dir]
 *   bun run packages/legal-kb/src/cli.ts search "<question>" [--pack tax] [--limit 5]
 *   bun run packages/legal-kb/src/cli.ts verify claims.json --out verdicts.json
 *
 * `sync` exits 0 and prints a changelog line per act; GitHub Actions turns changes into a PR.
 */
import fs from 'node:fs'
import path from 'node:path'
import { EliClient } from './eli.js'
import { PACKS } from './packs/index.js'
import {
  DEFAULT_DATA_DIR,
  loadKnowledgeBase,
  packDir,
  readActIndex,
  readAmendmentFile,
  writeActIndex,
} from './store.js'
import { buildActIndex, diffIndex } from './sync.js'
import { type CitationClaim, verifyCitations } from './verify.js'

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

function selectedPacks() {
  const ids = flag('pack')?.split(',')
  const unknown = ids?.filter((id) => !PACKS.some((p) => p.id === id)) ?? []
  if (unknown.length > 0) throw new Error(`Unknown pack(s): ${unknown.join(', ')}`)
  return PACKS.filter((p) => !ids || ids.includes(p.id))
}

async function sync(dataDir: string): Promise<void> {
  const only = flag('only')?.split(',')
  const packs = selectedPacks()
  const targets = packs.flatMap((pack) =>
    pack.sources.filter((s) => !only || only.includes(s.id)).map((source) => ({ pack, source })),
  )
  const client = new EliClient()
  const changes: string[] = []
  let failures = 0

  for (const { pack, source } of targets) {
    const dir = packDir(dataDir, pack.id)
    try {
      const next = await buildActIndex(
        client,
        source,
        undefined,
        undefined,
        readAmendmentFile(dir, source.id),
      )
      const change = diffIndex(readActIndex(dir, source.id), next)
      // Rewrite only on a real change so unchanged syncs produce an empty git diff.
      if (change.kind !== 'unchanged') writeActIndex(dir, next)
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
    const entry = `## ${new Date().toISOString().slice(0, 10)}\n${changes.map((c) => `- ${c}`).join('\n')}\n`
    fs.writeFileSync(
      changelog,
      [header, '', entry, ...rest.filter((line, i) => i > 0 || line !== '')].join('\n'),
    )
  }
  if (failures > 0) process.exitCode = 1
}

function search(dataDir: string): void {
  const query = process.argv[3]
  if (!query) throw new Error('Usage: cli.ts search "<question>"')
  const { index, acts } = loadKnowledgeBase(dataDir, { packs: selectedPacks().map((p) => p.id) })
  const limit = Number(flag('limit') ?? 5)
  for (const hit of index.search(query, { limit })) {
    const act = acts.find((a) => a.act.sourceId === hit.chunk.sourceId)
    console.log(
      `\n[${hit.score.toFixed(2)}] ${hit.chunk.citation} (stan prawny ${act?.act.legalStateDate})`,
    )
    console.log(hit.chunk.text.slice(0, 400))
  }
}

/**
 * verify <claims.json> --out <verdicts.json>
 * claims.json: [{ "id": "...", "basis": "Podstawa prawna : Art. 17. 1. ... Treść podstawy prawnej : ..." }]
 * Writes one verdict per claim and prints a status summary.
 */
function verify(dataDir: string): void {
  const input = process.argv[3]
  const out = flag('out')
  if (!input || !out) throw new Error('Usage: cli.ts verify <claims.json> --out <verdicts.json>')
  const claims = JSON.parse(fs.readFileSync(input, 'utf8')) as CitationClaim[]
  const { index, sources } = loadKnowledgeBase(dataDir, { packs: selectedPacks().map((p) => p.id) })
  const verdicts = claims.flatMap((claim) => verifyCitations(index, sources, claim))
  fs.writeFileSync(out, `${JSON.stringify(verdicts, null, 1)}\n`)

  const counts = new Map<string, number>()
  for (const v of verdicts) counts.set(v.status, (counts.get(v.status) ?? 0) + 1)
  console.log(`Verified ${verdicts.length} claims -> ${out}`)
  for (const [status, count] of [...counts].sort((a, b) => b[1] - a[1]))
    console.log(`  ${status}: ${count}`)
}

const command = process.argv[2]
const dataDir = flag('data') ?? DEFAULT_DATA_DIR
if (command === 'sync') await sync(dataDir)
else if (command === 'search') search(dataDir)
else if (command === 'verify') verify(dataDir)
else {
  console.error(
    'Usage: cli.ts sync [--pack ids] [--only ids] | search "<question>" [--pack ids] | verify <claims.json> --out <file>',
  )
  process.exitCode = 2
}
