# @agents/legal-kb

Polish legal acts from the official [Sejm ELI API](https://api.sejm.gov.pl/eli), split into citable units and searchable offline.

- **Current text, not the original.** For each act, the newest *tekst jednolity* is indexed. The original act is used only when no consolidated text exists.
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

## Sources

The sources are defined in `src/sources.ts`:

| id | Act | Indexed text |
|---|---|---|
| `ukp` | Ustawa o kierujących pojazdami | tekst jednolity |
| `prd` | Prawo o ruchu drogowym | tekst jednolity |
| `szkolenie` | Rozp. w sprawie szkolenia osób ubiegających się o uprawnienia… | tekst jednolity |
| `egzaminowanie` | Rozp. w sprawie egzaminowania… | original + amendments listed |
| `instruktorzy` | Rozp. w sprawie uzyskiwania uprawnień przez instruktorów i wykładowców | original + amendments listed |

## Known limitations

- **Pending amendments are listed, not merged.** The text of amending acts is not parsed yet, so the agent must warn when an amendment published after the *stan prawny* date may apply.
- **Footnotes are dropped.** In consolidated texts this includes notes like "w tym brzmieniu obowiązuje do…". Where an ustęp has two versions, both stay in one chunk.
- **Retrieval is lexical.** It uses BM25 with a light Polish stemmer and no embeddings. Retrieval quality is measured by the eval suite; embeddings are added only if the evals show they are needed.
