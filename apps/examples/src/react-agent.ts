/**
 * ReAct Agent Example
 *
 * This example demonstrates the ReAct (Reason + Act) pattern
 * for solving complex, multi-step problems.
 *
 * Run with: bun run apps/examples/src/react-agent.ts
 */

import { createAnthropic } from '@agents/providers'
import { createReActAgent } from '@agents/agents'
import { createCalculatorTool, createHttpFetchTool } from '@agents/tools'

async function main() {
  console.log('ReAct Agent Example\n')

  // Create an Anthropic provider
  const provider = createAnthropic({
    model: 'claude-sonnet-4-5-20250929',
    temperature: 0.5,
  })

  // Create tools
  const tools = [
    createCalculatorTool({ verbose: true }),
    createHttpFetchTool({ verbose: true }),
  ]

  // Create ReAct agent
  const agent = createReActAgent(provider, tools, {
    name: 'react-solver',
    verbose: true,
    maxIterations: 10,
  })

  // Complex task requiring multiple steps
  const task = `
    I need to calculate the total cost of a software project.
    The project will take 3 developers 4 months to complete.
    Each developer costs $150 per hour and works 160 hours per month.
    Add 15% for project management overhead.
    What's the total cost?
  `

  console.log('Task:', task.trim())
  console.log('\n--- Running ReAct Agent ---\n')

  const result = await agent.run(task)

  console.log('\n--- Result ---')
  console.log(`Answer: ${result.answer}`)
  console.log(`Iterations: ${result.iterations}`)
  console.log(`Tool calls: ${result.toolCalls.length}`)

  if (result.toolCalls.length > 0) {
    console.log('\nTool usage:')
    for (const call of result.toolCalls) {
      console.log(`  - ${call.name}: ${JSON.stringify(call.args)}`)
    }
  }
}

main().catch(console.error)
