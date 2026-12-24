# law-agent

Explains exam questions and answers follow-up questions using **current Polish law**, with citations verified against the official text (`@agents/legal-kb`).

- **Grounded.** The model sees only the provisions picked for the question (`[C1]`, `[C2]`…). Every citation is checked to be a verbatim quote from one of them.
- **Reviewable.** An explanation is `flagged` instead of `verified` when any of these hold:
  - a quote is not verbatim,
  - the model disagrees with the answer key,
  - the key looks outdated,
  - the question is about law (`basis: "law"`) but no citation could be verified.

  Topics the law does not regulate (didactics, psychology, physics, vehicle technique) get `basis: "general"`: explained from expert knowledge, without citations, and still checked against the answer key.

  The client app shows only `verified` explanations without review.
- **Cheap at scale.** Explanations are pre-generated once with the Message Batches API. Only follow-up questions run live, up to 3 per exam question.

## API (backend-to-backend, `Authorization: Bearer $SERVICE_TOKEN`)

| Endpoint | Body | Returns |
|---|---|---|
| `GET /health` | – | indexed acts and their legal-state dates |
| `POST /v1/explain` | `{ question }` | `Explanation` (summary, per-option reasoning, citations, status, flags) |
| `POST /v1/chat` | `{ question, explanationSummary?, history, message }` | `{ answer, citations, outOfScope, unverified }`. Returns 429 after 3 follow-ups. |

`question` is `{ id, text, answers: {a,b,c}, correctAnswers: ["b"], legalBasis?, image? }`. `image` is the question picture, sent to the model before the text: `{ mediaType: "image/png" | "image/jpeg" | "image/gif" | "image/webp", data: "<base64 without data: prefix>" }` (max 5 MB decoded) or `{ url: "https://…" }`. User authentication, paid entitlements and usage limits belong to the caller.

## Run

```bash
SERVICE_TOKEN=$(openssl rand -hex 32) ANTHROPIC_API_KEY=... bun run apps/law-agent/src/server.ts
bun --env-file=.env run apps/law-agent/scripts/smoke.ts   # one live explanation + follow-up (about 0.1 zł)

# Pre-generate explanations (50% cheaper, asynchronous):
bun run apps/law-agent/src/cli.ts submit questions.json
bun run apps/law-agent/src/cli.ts collect <batchId> questions.json --out explanations.json
```

The model defaults to `claude-opus-5-5`. Override it with `LAW_AGENT_MODEL`.

The container is built from the repository root: `docker build -f apps/law-agent/Dockerfile .`
