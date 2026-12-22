# AI Agents Monorepo

[![CI](https://github.com/huudy/agents-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/huudy/agents-ai/actions/workflows/ci.yml)

A modern, type-safe framework for building AI agents with TypeScript and Bun.

## Features

- **Multi-Provider Support**: OpenAI, Anthropic Claude, Ollama (local)
- **Pre-built Agents**: ReAct, Research, and Assistant agents
- **Modular Tools**: Calculator, web search, HTTP fetch, file operations
- **LangGraph Integration**: Think → Act → Observe loop as a typed state graph
- **Type-Safe**: Full TypeScript with strict mode
- **Modern Stack**: Bun runtime, ESM, Biome linting

## Quick Start

```bash
# Install dependencies
bun install

# Set up environment variables
cp .env.example .env
# Edit .env with your API keys

# Run an example
bun run apps/examples/src/basic-agent.ts

# Or use the CLI
bun run apps/cli/src/index.ts chat
```

## Project Structure

```
agents/
├── packages/
│   ├── core/          # Core agent framework (LangGraph orchestration)
│   ├── providers/     # LLM providers (OpenAI, Anthropic, Ollama)
│   ├── tools/         # Reusable agent tools
│   └── agents/        # Pre-built agent implementations
├── apps/
│   ├── cli/           # Command-line interface
│   └── examples/      # Example implementations
└── docs/              # Documentation
```

## Packages

### @agents/core

The foundational framework for building agents:

```typescript
import { Agent, createToolExecutor } from '@agents/core'

const agent = new Agent(config, provider, toolExecutor)
const result = await agent.run({ input: 'Your task here' })
```

### @agents/providers

LLM provider implementations:

```typescript
import { createOpenAI, createAnthropic, createOllama } from '@agents/providers'

// OpenAI
const openai = createOpenAI({ model: 'gpt-4-turbo-preview' })

// Anthropic
const claude = createAnthropic() // defaults to claude-opus-5-5, override with ANTHROPIC_MODEL

// Ollama (local)
const ollama = createOllama({ model: 'llama3.2' })
```

### @agents/tools

Pre-built tools for agents:

```typescript
import {
  createCalculatorTool,
  createWebSearchTool,
  createHttpFetchTool,
  createReadFileTool,
  createWriteFileTool,
} from '@agents/tools'

const tools = [
  createCalculatorTool(),
  createWebSearchTool({ engine: 'tavily' }),
  createHttpFetchTool(),
]
```

### @agents/agents

Ready-to-use agent implementations:

```typescript
import { createReActAgent, createResearchAgent, createAssistantAgent } from '@agents/agents'

// ReAct agent for complex reasoning
const react = createReActAgent(provider, tools, { maxIterations: 10 })

// Research agent for web research
const researcher = createResearchAgent(provider, { webSearchConfig: { engine: 'tavily' } })

// General-purpose assistant
const assistant = createAssistantAgent(provider)
```

## CLI Usage

```bash
# Interactive chat
bun run apps/cli/src/index.ts chat --provider anthropic

# Research a topic
bun run apps/cli/src/index.ts research "Latest AI agent frameworks"

# Run a task with ReAct
bun run apps/cli/src/index.ts run "Calculate compound interest on $1000 at 5% for 10 years"

# Quick calculation
bun run apps/cli/src/index.ts calc "sqrt(144) + 2^3"
```

## Creating Custom Tools

```typescript
import type { ToolRegistration } from '@agents/core'

const myTool: ToolRegistration = {
  definition: {
    name: 'my_tool',
    description: 'What this tool does',
    parameters: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'Input value' },
      },
      required: ['input'],
    },
  },
  execute: async (args) => {
    const { input } = args as { input: string }
    // Your tool logic here
    return { success: true, data: `Processed: ${input}` }
  },
}
```

## Environment Variables

| Variable | Description |
|----------|-------------|
| `OPENAI_API_KEY` | OpenAI API key |
| `ANTHROPIC_API_KEY` | Anthropic API key |
| `TAVILY_API_KEY` | Tavily search API key |
| `SERPER_API_KEY` | Serper search API key |
| `BRAVE_API_KEY` | Brave search API key |

## Development

```bash
# Build all packages
bun run build

# Run tests
bun test

# Type check
bun run typecheck

# Lint and format
bun run lint:fix
```

## License

MIT
