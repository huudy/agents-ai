import { describe, expect, test } from 'bun:test'
import { loadKnowledgeBase } from '@agents/legal-kb'
import type Anthropic from '@anthropic-ai/sdk'
import { answerFollowUp } from './chat.js'
import { type ExamQuestion, buildContext } from './context.js'
import { type MessagesClient, explainQuestion } from './explain.js'
import { MAX_IMAGE_BYTES, createHandler } from './server.js'

// The real, versioned driving index: tests exercise actual retrieval.
const kb = loadKnowledgeBase(undefined, { packs: ['driving'] })

const question: ExamQuestion = {
  id: 'q-instr-1',
  text: 'Instruktorem może zostać osoba, która posiada prawo jazdy kategorii B co najmniej przez okres:',
  answers: { a: '1 roku', b: '2 lat', c: '3 lat' },
  correctAnswers: ['b'],
  legalBasis: 'Podstawa prawna : Art. 33. 1. Ustawa o kierujących pojazdami',
}

/** Fake client that returns a fixed JSON body and records the request. */
function fakeClient(body: unknown, stop: Anthropic.Message['stop_reason'] = 'end_turn') {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = []
  const client: MessagesClient = {
    messages: {
      create: async (params) => {
        requests.push(params)
        return {
          id: 'msg',
          type: 'message',
          role: 'assistant',
          model: params.model,
          content: [{ type: 'text', text: JSON.stringify(body), citations: null }],
          stop_reason: stop,
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        } as unknown as Anthropic.Message
      },
    },
  }
  return { client, requests }
}

/** A verbatim fragment of the real art. 33 ust. 1 text, taken from the index. */
const art33 = kb.index.getUnit('ukp', '33').find((c) => c.paragraph === '1')
const art33Quote = art33?.text.match(/kategorii B co najmniej przez okres 2 lat[^,;]*/)?.[0] ?? ''

describe('buildContext', () => {
  test('puts the provision cited by the question first, then search hits', () => {
    const context = buildContext(kb, question)
    expect(context[0]?.chunk.citation).toBe('art. 33 ust. 1 ustawy o kierujących pojazdami')
    expect(context.map((c) => c.ref)).toEqual(context.map((_, i) => `C${i + 1}`))
    expect(context.length).toBeLessThanOrEqual(6)
  })

  test('includes the art. 2 definition chunk when the question uses a defined term', () => {
    const defQuestion: ExamQuestion = {
      id: 'q-def',
      text: 'Pojazd samochodowy to pojazd silnikowy, którego konstrukcja umożliwia jazdę z prędkością przekraczającą:',
      answers: { a: '20 km/h', b: '25 km/h', c: '30 km/h' },
      correctAnswers: ['b'],
    }
    const context = buildContext(kb, defQuestion)
    const art2 = context.filter((c) => c.chunk.number === '2' && c.chunk.kind === 'art')
    expect(art2.some((c) => c.chunk.text.includes('pojazd samochodowy –'))).toBe(true)
  })

  test('adds no definitions when the question uses no defined term', () => {
    const didactics: ExamQuestion = {
      id: 'q-did',
      text: 'Metoda pokazu w nauczaniu czynności praktycznych obejmuje:',
      answers: { a: 'pokaz w tempie normalnym', b: 'wykład', c: 'dyskusję' },
      correctAnswers: ['a'],
    }
    const context = buildContext(kb, didactics)
    expect(context.some((c) => c.chunk.number === '2' && c.chunk.kind === 'art')).toBe(false)
  })
})

describe('explainQuestion', () => {
  const good = {
    summary: 'Instruktor musi mieć prawo jazdy kategorii B od co najmniej 2 lat.',
    options: [
      { key: 'a', isCorrect: false, why: 'Za krótko.' },
      { key: 'b', isCorrect: true, why: 'Tak stanowi art. 33 ust. 1.' },
      { key: 'c', isCorrect: false, why: 'Tyle wymagał dawny przepis.' },
    ],
    basis: 'law',
    citations: [{ ref: 'C1', quote: art33Quote }],
    keyMatchesLaw: true,
    confidence: 'high',
    note: '',
  }

  test('verifies an explanation with a verbatim citation that agrees with the key', async () => {
    expect(art33Quote.length).toBeGreaterThan(20)
    const { client, requests } = fakeClient(good)
    const result = await explainQuestion(client, kb, question)

    expect(result.status).toBe('verified')
    expect(result.citations[0]).toMatchObject({
      citation: 'art. 33 ust. 1 ustawy o kierujących pojazdami',
    })
    // The date comes from the indexed act, so it moves with every legal-kb sync.
    expect(result.citations[0]?.legalStateDate).toBe(
      kb.acts.find((a) => a.act.sourceId === 'ukp')?.act.legalStateDate,
    )
    // The system prompt is cacheable and the output is constrained by a JSON schema.
    const params = requests[0]
    expect(Array.isArray(params?.system) && params.system[0]?.cache_control).toEqual({
      type: 'ephemeral',
    })
    expect(params?.output_config?.format?.type).toBe('json_schema')
  })

  test('flags invented quotes, unknown refs and disagreement with the key', async () => {
    const { client } = fakeClient({
      ...good,
      options: good.options.map((o) => ({ ...o, isCorrect: o.key === 'c' })),
      citations: [
        { ref: 'C1', quote: 'instruktor musi mieć prawo jazdy od trzech lat i ukończone studia' },
        { ref: 'C99', quote: art33Quote },
      ],
    })
    const result = await explainQuestion(client, kb, question)

    expect(result.status).toBe('flagged')
    expect(result.citations).toHaveLength(0)
    expect(result.flags.join('\n')).toContain('nie jest dosłowny')
    expect(result.flags.join('\n')).toContain('C99')
    expect(result.flags.join('\n')).toContain('Model wskazuje c, klucz: b')
  })

  test('verifies a general (non-legal) explanation without citations', async () => {
    const { client } = fakeClient({ ...good, basis: 'general', citations: [] })
    const result = await explainQuestion(client, kb, question)

    expect(result.status).toBe('verified')
    expect(result.basis).toBe('general')
    expect(result.flags).toEqual([])
  })

  test('keeps verified citations of a general explanation without requiring them', async () => {
    const { client } = fakeClient({ ...good, basis: 'general' })
    const result = await explainQuestion(client, kb, question)

    expect(result.status).toBe('verified')
    expect(result.citations).toHaveLength(1)
  })

  test('still flags a legal explanation without a verified citation', async () => {
    const { client } = fakeClient({ ...good, citations: [], confidence: 'low', note: 'Brak' })
    const result = await explainQuestion(client, kb, question)

    expect(result.status).toBe('flagged')
    expect(result.basis).toBe('law')
    expect(result.flags).toContain('Brak zweryfikowanego cytatu z przepisów')
  })

  test('flags a general explanation that disagrees with the key', async () => {
    const { client } = fakeClient({
      ...good,
      basis: 'general',
      citations: [],
      options: good.options.map((o) => ({ ...o, isCorrect: o.key === 'a' })),
    })
    const result = await explainQuestion(client, kb, question)

    expect(result.status).toBe('flagged')
    expect(result.flags).toEqual(['Model wskazuje a, klucz: b'])
  })

  test('sends the question picture before the text', async () => {
    const { client, requests } = fakeClient(good)
    const image = { mediaType: 'image/png' as const, data: 'iVBORw0KGgo=' }
    await explainQuestion(client, kb, { ...question, image })

    const content = requests[0]?.messages[0]?.content
    expect(Array.isArray(content)).toBe(true)
    if (!Array.isArray(content)) return
    expect(content[0]).toEqual({
      type: 'image',
      source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' },
    })
    expect(content[1]?.type).toBe('text')
    expect(content).toHaveLength(2)
  })

  test('keeps a plain text prompt without a picture', async () => {
    const { client, requests } = fakeClient(good)
    await explainQuestion(client, kb, question)
    expect(typeof requests[0]?.messages[0]?.content).toBe('string')
  })

  test('rejects truncated responses', async () => {
    const { client } = fakeClient(good, 'max_tokens')
    await expect(explainQuestion(client, kb, question)).rejects.toThrow('truncated')
  })
})

describe('answerFollowUp', () => {
  test('keeps only verified citations and marks the answer unverified otherwise', async () => {
    const { client, requests } = fakeClient({
      answer: 'Tak, wymagane są 2 lata.',
      citations: [
        { ref: 'C1', quote: art33Quote },
        { ref: 'C1', quote: 'zmyślony cytat którego nie ma w przepisie wcale' },
      ],
      outOfScope: false,
    })
    const result = await answerFollowUp(client, kb, {
      question,
      history: [],
      message: 'A czy liczy się okres zatrzymania prawa jazdy?',
    })
    expect(result.citations).toHaveLength(1)
    expect(result.unverified).toBe(true)
    expect(requests[0]?.messages.at(-1)).toEqual({
      role: 'user',
      content: 'A czy liczy się okres zatrzymania prawa jazdy?',
    })
  })

  test('sends a picture URL first in the chat intro', async () => {
    const { client, requests } = fakeClient({
      answer: 'Znak B-1.',
      citations: [],
      outOfScope: false,
    })
    const url = 'https://example.com/q.jpg'
    const result = await answerFollowUp(client, kb, {
      question: { ...question, image: { url } },
      history: [],
      message: 'Co jest na obrazku?',
    })
    expect(result.unverified).toBe(false)
    const content = requests[0]?.messages[0]?.content
    expect(Array.isArray(content) && content[0]).toEqual({
      type: 'image',
      source: { type: 'url', url },
    })
  })

  test('refuses a fourth follow-up', async () => {
    const { client } = fakeClient({})
    const history = Array.from({ length: 3 }, () => [
      { role: 'user' as const, content: 'pytanie' },
      { role: 'assistant' as const, content: 'odpowiedź' },
    ]).flat()
    await expect(
      answerFollowUp(client, kb, { question, history, message: 'czwarte' }),
    ).rejects.toThrow('Limit 3')
  })
})

describe('HTTP handler', () => {
  const token = 'x'.repeat(40)
  const { client } = fakeClient({ answer: 'Poza zakresem.', citations: [], outOfScope: true })
  const handler = createHandler({ kb, client, token, log: () => {} })
  const post = (path: string, body: unknown, auth = `Bearer ${token}`) =>
    handler(
      new Request(`http://local${path}`, {
        method: 'POST',
        headers: { authorization: auth, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    )

  test('health is public and lists acts with legal-state dates', async () => {
    const response = await handler(new Request('http://local/health'))
    const body = (await response.json()) as { acts: { id: string }[] }
    expect(response.status).toBe(200)
    expect(body.acts.map((a) => a.id)).toContain('ukp')
  })

  test('rejects missing or wrong tokens', async () => {
    expect((await post('/v1/chat', {}, 'Bearer wrong')).status).toBe(401)
    expect((await post('/v1/chat', {}, '')).status).toBe(401)
  })

  test('validates input and maps the follow-up limit to 429', async () => {
    expect((await post('/v1/chat', { question })).status).toBe(400)
    const history = Array.from({ length: 6 }, (_, i) => ({
      role: i % 2 ? 'assistant' : 'user',
      content: 'x',
    }))
    expect((await post('/v1/chat', { question, history, message: 'czwarte' })).status).toBe(429)
    const ok = await post('/v1/chat', { question, history: [], message: 'Jaka jest pogoda?' })
    expect(ok.status).toBe(200)
    expect(((await ok.json()) as { outOfScope: boolean }).outOfScope).toBe(true)
  })

  test('accepts a question picture and rejects invalid or oversized ones', async () => {
    const chat = (image: unknown) =>
      post('/v1/chat', { question: { ...question, image }, history: [], message: 'Co widać?' })

    expect((await chat({ mediaType: 'image/png', data: 'iVBORw0KGgo=' })).status).toBe(200)
    expect((await chat({ url: 'https://example.com/q.png' })).status).toBe(200)
    expect((await chat({ mediaType: 'image/bmp', data: 'iVBORw0KGgo=' })).status).toBe(400)
    expect(
      (await chat({ mediaType: 'image/png', data: 'data:image/png;base64,iVBORw0KGgo=' })).status,
    ).toBe(400)
    expect((await chat({ url: 'http://example.com/q.png' })).status).toBe(400)
    const oversized = 'A'.repeat(Math.ceil(((MAX_IMAGE_BYTES + 1024) * 4) / 3 / 4) * 4)
    expect((await chat({ mediaType: 'image/png', data: oversized })).status).toBe(400)
  })
})
