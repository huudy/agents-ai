#!/usr/bin/env bun
/**
 * Pre-generate explanations with the Message Batches API (50% cheaper, asynchronous).
 *
 *   bun run apps/law-agent/src/cli.ts submit questions.json
 *   bun run apps/law-agent/src/cli.ts collect <batchId> questions.json --out explanations.json
 *
 * questions.json: ExamQuestion[] exported by the client app (stays outside this repo).
 * `collect` rebuilds each prompt's context from the same index, so citations can be verified.
 */
import fs from 'node:fs'
import { loadKnowledgeBase } from '@agents/legal-kb'
import Anthropic from '@anthropic-ai/sdk'
import type { ExamQuestion } from './context.js'
import {
  type Explanation,
  buildExplainRequest,
  responseJson,
  validateExplanation,
} from './explain.js'

const CUSTOM_ID = /^[a-zA-Z0-9_-]{1,64}$/

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

function readQuestions(file: string | undefined): ExamQuestion[] {
  if (!file) throw new Error('Missing questions.json')
  const questions = JSON.parse(fs.readFileSync(file, 'utf8')) as ExamQuestion[]
  const bad = questions.filter((q) => !CUSTOM_ID.test(q.id))
  if (bad.length > 0)
    throw new Error(
      `Question ids must match ${CUSTOM_ID}: ${bad
        .slice(0, 3)
        .map((q) => q.id)
        .join(', ')}`,
    )
  return questions
}

const kb = loadKnowledgeBase(undefined, { packs: ['driving'] })
const client = new Anthropic()
const command = process.argv[2]

if (command === 'submit') {
  const questions = readQuestions(process.argv[3])
  const batch = await client.messages.batches.create({
    requests: questions.map((q) => ({
      custom_id: q.id,
      params: buildExplainRequest(kb, q).params,
    })),
  })
  console.log(`Submitted ${questions.length} questions. Batch: ${batch.id}`)
  console.log(
    `Collect when done: cli.ts collect ${batch.id} ${process.argv[3]} --out explanations.json`,
  )
} else if (command === 'collect') {
  const [batchId, file] = [process.argv[3], process.argv[4]]
  const out = flag('out')
  if (!batchId || !out) throw new Error('Usage: cli.ts collect <batchId> questions.json --out file')
  const batch = await client.messages.batches.retrieve(batchId)
  if (batch.processing_status !== 'ended') {
    console.log(`Batch ${batchId} is ${batch.processing_status}; try again later.`)
    process.exit(0)
  }
  const byId = new Map(readQuestions(file).map((q) => [q.id, q]))
  const explanations: Explanation[] = []
  const failed: string[] = []
  // Results arrive in any order: key them by custom_id.
  for await (const result of await client.messages.batches.results(batchId)) {
    const question = byId.get(result.custom_id)
    if (!question || result.result.type !== 'succeeded') {
      failed.push(result.custom_id)
      continue
    }
    try {
      const { context } = buildExplainRequest(kb, question)
      const model = result.result.message.model
      explanations.push(
        validateExplanation(question, context, responseJson(result.result.message), model),
      )
    } catch (error) {
      failed.push(
        `${result.custom_id} (${error instanceof Error ? error.message : 'invalid output'})`,
      )
    }
  }
  fs.writeFileSync(out, `${JSON.stringify(explanations, null, 1)}\n`)
  const flagged = explanations.filter((e) => e.status === 'flagged').length
  console.log(`Saved ${explanations.length} explanations to ${out} (${flagged} flagged for review)`)
  if (failed.length > 0) console.log(`Failed (${failed.length}): ${failed.slice(0, 20).join(', ')}`)
} else {
  console.error('Usage: cli.ts submit questions.json | collect <batchId> questions.json --out file')
  process.exitCode = 2
}
