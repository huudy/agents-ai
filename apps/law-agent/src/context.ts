import {
  type LegalChunk,
  type LegalKnowledgeBase,
  parseBases,
  resolveSourceId,
} from '@agents/legal-kb'

/** An exam question as stored by the client app (e.g. a Firestore document). */
export interface ExamQuestion {
  /** Stable id of the question in the client's database */
  id: string
  text: string
  /** Answer options keyed by letter: { a: "…", b: "…" } */
  answers: Record<string, string>
  /** Letters of the correct answers according to the answer key */
  correctAnswers: string[]
  /** Optional legal basis written by the question author ("Podstawa prawna: Art. 33. 1. …") */
  legalBasis?: string
}

/** A provision shown to the model, referenced as [C1], [C2]… */
export interface ContextChunk {
  ref: string
  chunk: LegalChunk
  legalStateDate: string
  pendingAmendments: number
}

const DEFAULT_LIMIT = 6

/**
 * Pick the provisions the model may rely on:
 * 1. units cited in the question's own legal basis (if the act is indexed),
 * 2. then the best search hits for the question and its correct answers.
 */
export function buildContext(
  kb: LegalKnowledgeBase,
  question: ExamQuestion,
  extraQuery = '',
  limit = DEFAULT_LIMIT,
): ContextChunk[] {
  const picked: LegalChunk[] = []
  const add = (chunk: LegalChunk) => {
    if (picked.length < limit && !picked.some((c) => c.id === chunk.id)) picked.push(chunk)
  }

  for (const basis of question.legalBasis ? parseBases(question.legalBasis) : []) {
    const sourceId = resolveSourceId(basis.actHint, kb.sources)
    if (!sourceId) continue
    const unit = kb.index
      .getUnit(sourceId, basis.number)
      .filter((c) => (basis.kind === 'annex' ? c.kind === 'annex' : c.kind !== 'annex'))
    const scoped = basis.paragraph ? unit.filter((c) => c.paragraph === basis.paragraph) : unit
    for (const chunk of (scoped.length > 0 ? scoped : unit).slice(0, 2)) add(chunk)
  }

  const correctText = question.correctAnswers.map((k) => question.answers[k] ?? '').join(' ')
  const query = `${question.text} ${correctText} ${extraQuery}`
  for (const hit of kb.index.search(query, { limit: limit * 2 })) add(hit.chunk)

  return picked.map((chunk, i) => {
    const act = kb.acts.find((a) => a.act.sourceId === chunk.sourceId)
    return {
      ref: `C${i + 1}`,
      chunk,
      legalStateDate: act?.act.legalStateDate ?? 'nieznany',
      pendingAmendments: act?.pendingAmendments.length ?? 0,
    }
  })
}

/** Render provisions for the prompt. Stable order and format keep prompts reproducible. */
export function renderContext(context: ContextChunk[]): string {
  return context
    .map(
      (c) =>
        `[${c.ref}] ${c.chunk.citation} (stan prawny ${c.legalStateDate})\n${c.chunk.text.trim()}`,
    )
    .join('\n\n')
}

export function renderQuestion(question: ExamQuestion): string {
  const answers = Object.entries(question.answers)
    .map(([key, text]) => `${key}) ${text}`)
    .join('\n')
  return `Pytanie: ${question.text}\n${answers}\nKlucz odpowiedzi: ${question.correctAnswers.join(', ')}`
}
