import { loadKnowledgeBase } from '@agents/legal-kb'
/** Live smoke test: one explanation + one follow-up (~0.1 zł). Run: bun --env-file=.env run apps/law-agent/scripts/smoke.ts */
import Anthropic from '@anthropic-ai/sdk'
import { answerFollowUp } from '../src/chat.js'
import { explainQuestion } from '../src/explain.js'
const kb = loadKnowledgeBase(undefined, { packs: ['driving'] })
const q = {
  id: 'live-1',
  text: 'Instruktorem może zostać osoba, która posiada prawo jazdy kategorii B co najmniej przez okres:',
  answers: { a: '1 roku', b: '2 lat', c: '3 lat' },
  correctAnswers: ['b'],
  legalBasis: 'Podstawa prawna : Art. 33. 1. Ustawa o kierujących pojazdami',
}
const client = new Anthropic()
const t0 = Date.now()
const e = await explainQuestion(client, kb, q)
console.log(JSON.stringify(e, null, 1), `\n[${Date.now() - t0} ms]`)
const t1 = Date.now()
const c = await answerFollowUp(client, kb, {
  question: q,
  explanationSummary: e.summary,
  history: [],
  message: 'Czy oprócz prawa jazdy instruktor musi mieć jakieś badania lekarskie?',
})
console.log(JSON.stringify(c, null, 1), `\n[${Date.now() - t1} ms]`)
