/**
 * Research Agent Example
 *
 * This example shows how to use the research agent
 * for web-based information gathering.
 *
 * Note: Requires TAVILY_API_KEY, SERPER_API_KEY, or BRAVE_API_KEY
 *
 * Run with: bun run apps/examples/src/research-agent.ts
 */

import { createResearchAgent } from '@agents/agents'
import { createOpenAI } from '@agents/providers'

async function main() {
  console.log('Research Agent Example\n')

  // Create provider
  const provider = createOpenAI({
    model: 'gpt-4-turbo-preview',
  })

  // Create research agent with Tavily search
  const agent = createResearchAgent(provider, {
    verbose: true,
    maxIterations: 15,
    webSearchConfig: {
      engine: 'tavily',
      maxResults: 5,
    },
  })

  // Example 1: Research a topic
  console.log('--- Example 1: Topic Research ---')
  const researchResult = await agent.research(
    'What are the latest developments in AI agents in 2024?',
  )
  console.log(`\nFindings:\n${researchResult.answer}\n`)

  // Example 2: Answer a specific question
  console.log('--- Example 2: Question Answering ---')
  const answerResult = await agent.answer('What is LangGraph and how does it help build AI agents?')
  console.log(`\nAnswer:\n${answerResult.answer}\n`)

  // Example 3: Compare topics
  console.log('--- Example 3: Comparison ---')
  const compareResult = await agent.compare(
    ['LangChain', 'LlamaIndex', 'AutoGPT'],
    ['ease of use', 'features', 'community support'],
  )
  console.log(`\nComparison:\n${compareResult.answer}\n`)

  console.log('Done!')
}

main().catch(console.error)
