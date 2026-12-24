# @agents/legal-kb

Polish legal acts from the official [Sejm ELI API](https://api.sejm.gov.pl/eli), split into citable units and searchable offline.

- **Current text, not the original.** When ELI offers a *tekst ujednolicony* (unified text kept current by Kancelaria Sejmu), it is indexed. Otherwise the newest *tekst jednolity* is used, and the original act only when no consolidated text exists.
- **Explicit freshness.** Every act records its *stan prawny* date and the amending acts published after it. Answers can then say what the indexed text does not yet include.
- **Precise citations.** Text is split by legal structure (art./§ → ust.). Each chunk carries a ready-to-quote citation such as `art. 33 ust. 1 ustawy o kierujących pojazdami`.
- **Versioned data.** The index lives in `data/*.json`. A daily GitHub Action re-syncs it and opens a PR when anything changes. `data/CHANGELOG.md` is the audit trail.

## Usage

```bash
bun run packages/legal-kb/src/cli.ts sync                 # fetch + parse all sources
bun run packages/legal-kb/src/cli.ts sync --only ukp      # one act
bun run packages/legal-kb/src/cli.ts search "ile lat prawa jazdy musi mieć instruktor"
```

```ts
import { loadKnowledgeBase } from '@agents/legal-kb'

const { acts, index } = loadKnowledgeBase()
const hits = index.search('warsztaty doskonalenia zawodowego instruktorów', { limit: 5 })
```

## Verifying quoted legal bases

Learning materials and exam-prep questions often quote a provision under "Podstawa prawna". `verify` checks each quote against the current law. It is deterministic, needs no LLM and costs nothing to run.

```bash
# claims.json: [{ "id": "q1", "basis": "Podstawa prawna : Art. 33. 1. Ustawa o kierujących pojazdami\nTreść podstawy prawnej : …" }]
bun run packages/legal-kb/src/cli.ts verify claims.json --out verdicts.json
```

Every basis in a field is split out and gets one of these statuses:

| Status | Meaning |
|---|---|
| `match` | The quote matches the current text, including all numbers. |
| `minor-diff` | Similar wording; `numbersOnlyInQuote` lists values that changed (e.g. `3` when "3 lat" became "2 lat"). |
| `changed` | The cited provision now reads differently. `suggestedCitation` points to the closest current provision. |
| `wrong-citation` | The quote is current law but sits under a different act or unit. `suggestedCitation` gives the correct one. |
| `unit-not-found` | The cited provision is not in the current text. |
| `unsupported-act` | The cited act is not indexed. |
| `unparsed` | The basis is not in a recognised format. |

A changed provision does not prove that an answer is wrong. It marks the question for review.

## Sources

The sources are defined in `src/sources.ts`:

| id | Act | Indexed text |
|---|---|---|
| `ukp` | Ustawa o kierujących pojazdami | tekst ujednolicony |
| `prd` | Prawo o ruchu drogowym | tekst ujednolicony |
| `szkolenie` | Rozp. w sprawie szkolenia osób ubiegających się o uprawnienia… | tekst jednolity |
| `egzaminowanie` | Rozp. w sprawie egzaminowania… | original + amendments listed |
| `instruktorzy` | Rozp. w sprawie uzyskiwania uprawnień przez instruktorów i wykładowców | original + amendments listed |
| `znaki` | Rozp. w sprawie znaków i sygnałów drogowych | tekst jednolity |
| `warunki-techniczne` | Rozp. w sprawie warunków technicznych pojazdów… | tekst jednolity |

## Known limitations

- **A unified text is not an official text.** Kancelaria Sejmu prepares it from the consolidated text and every amendment since. Its date is the *stan prawny*. Pending changes are marked in it as `[current wording]` next to `<future wording>`; the index keeps the current wording, and those changes stay in `pendingAmendments` until they are in force. ELI offers unified texts only for some statutes, not for regulations.
- **Regulations: amendments are merged from checked files.** Regulations have no unified text, so `data/<pack>/<id>.amendments.json` lists, per amending act, the changes to make (`edit`, `set`, `insert`, `append`, `add`, `remove`, `replaceAnnex`). Every sync downloads the amending acts and verifies each change: the new wording must appear verbatim in the amending act, and the passage it replaces must occur exactly once. A change that no longer fits fails the sync. Changed chunks carry `amendedBy`; merged acts leave `pendingAmendments`. A new amending act shows up in `pendingAmendments` until its changes are added to the file. Changes to drawings (e.g. sign images) cannot be expressed and are not merged.
- **Consolidated texts list two wordings of a pending change.** Footnotes say which one is in force ("W tym brzmieniu obowiązuje do…", "wejdzie w życie z dniem…"). The parser keeps the wording in force on the sync date and drops footnote bodies, so a daily sync also picks up changes as their dates arrive.
- **Footnotes are dropped.** In consolidated texts this includes notes like "w tym brzmieniu obowiązuje do…". Where an ustęp has two versions, both stay in one chunk.
- **Retrieval is lexical.** It uses BM25 with a light Polish stemmer and no embeddings. Retrieval quality is measured by the eval suite; embeddings are added only if the evals show they are needed.
