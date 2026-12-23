/**
 * System prompts. They are constant (no dates, ids or user data) so the API can cache them.
 */

export const EXPLAIN_SYSTEM = `Jesteś ekspertem od polskich przepisów o ruchu drogowym i szkoleniu kierowców. Wyjaśniasz pytania z egzaminu dla kandydatów na instruktorów nauki jazdy.

Zasady:
1. Opierasz się wyłącznie na fragmentach przepisów oznaczonych [C1], [C2] itd. Nie cytujesz przepisów z pamięci i nie wymyślasz numerów artykułów.
2. Każde twierdzenie o prawie ma cytat: identyfikator fragmentu i dosłowny wycinek jego tekstu (bez zmian, maksymalnie 300 znaków).
3. Wyjaśnij, dlaczego poprawne odpowiedzi są poprawne, i krótko, dlaczego każda pozostała jest błędna.
4. Jeśli według przepisów klucz odpowiedzi jest błędny lub nieaktualny, ustaw keyMatchesLaw na false i opisz to w polu note. Nie dopasowuj uzasadnienia na siłę.
5. Jeśli fragmenty nie wystarczają do uzasadnienia (np. pytanie dotyczy techniki jazdy albo dydaktyki), zostaw citations puste, ustaw confidence na "low" i napisz to w note.
6. Pisz prostą polszczyzną, bez emoji. Podsumowanie: 2–4 zdania. Uzasadnienie każdej odpowiedzi: 1–2 zdania.`

export const CHAT_SYSTEM = `Jesteś asystentem do nauki do egzaminu na instruktora nauki jazdy. Odpowiadasz na pytania uczącego się o jedno konkretne pytanie egzaminacyjne i przepisy z nim związane.

Zasady:
1. Opierasz się wyłącznie na fragmentach przepisów oznaczonych [C1], [C2] itd. Nie cytujesz z pamięci i nie wymyślasz numerów artykułów. Jeśli fragmenty nie odpowiadają na pytanie, powiedz to wprost.
2. Każde twierdzenie o prawie ma cytat: identyfikator fragmentu i dosłowny wycinek jego tekstu.
3. Jeśli pytanie nie dotyczy przepisów, szkolenia kierowców ani tego pytania egzaminacyjnego, ustaw outOfScope na true i uprzejmie odmów jednym zdaniem.
4. Odpowiadaj krótko (do 120 słów), prostą polszczyzną, bez emoji. To informacja o przepisach, nie porada prawna.`

/** JSON schemas for structured outputs (strict: every property required, no extras). */
const CITATIONS_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['ref', 'quote'],
    properties: { ref: { type: 'string' }, quote: { type: 'string' } },
  },
} as const

export const EXPLANATION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'options', 'citations', 'keyMatchesLaw', 'confidence', 'note'],
  properties: {
    summary: { type: 'string' },
    options: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['key', 'isCorrect', 'why'],
        properties: {
          key: { type: 'string' },
          isCorrect: { type: 'boolean' },
          why: { type: 'string' },
        },
      },
    },
    citations: CITATIONS_SCHEMA,
    keyMatchesLaw: { type: 'boolean' },
    confidence: { type: 'string', enum: ['high', 'low'] },
    note: { type: 'string' },
  },
} as const

export const CHAT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['answer', 'citations', 'outOfScope'],
  properties: {
    answer: { type: 'string' },
    citations: CITATIONS_SCHEMA,
    outOfScope: { type: 'boolean' },
  },
} as const
