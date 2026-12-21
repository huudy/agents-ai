/**
 * Basic Agent Example
 *
 * This example shows how to create a simple agent with basic tools.
 *
 * Run with: bun run apps/examples/src/basic-agent.ts
 */

import { createAssistantAgent } from '@agents/agents'
import { createOpenAI } from '@agents/providers'

async function main() {
  console.log('Basic Agent Example\n')

  // Create a provider (uses OPENAI_API_KEY env var)
  const provider = createOpenAI({
    model: 'gpt-4-turbo-preview',
    temperature: 0.7,
  })

  // Create an assistant agent with basic tools
  const agent = createAssistantAgent(provider, {
    name: 'basic-assistant',
    verbose: true,
    toolsConfig: {
      calculator: true,
      httpFetch: true,
      fileOps: false,
      webSearch: false,
    },
  })

  // Example 1: Simple calculation
  console.log('--- Example 1: Calculation ---')
  const calcResult = await agent.chat('What is 15% of 250, and then add 42 to that result?')
  console.log(`Answer: ${calcResult.answer}\n`)

  // Example 2: Fetching data
  console.log('--- Example 2: Fetch ---')
  const fetchResult = await agent.chat(
    'Fetch the GitHub API and tell me what endpoints are available',
  )
  console.log(`Answer: ${fetchResult.answer}\n`)

  // Example 3: General question
  console.log('--- Example 3: General ---')
  const generalResult = await agent.ask(
    'Explain the difference between REST and GraphQL in 2 sentences',
  )
  console.log(`Answer: ${generalResult}\n`)

  console.log('Done!')
}

main().catch(console.error)
