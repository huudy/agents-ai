#!/usr/bin/env bun
import { createAssistantAgent, createReActAgent, createResearchAgent } from '@agents/agents'
import { type ProviderType, createProvider } from '@agents/providers'
import {
  type ToolResultWrapper,
  createCalculatorTool,
  createHttpFetchTool,
  createTools,
  createWebSearchTool,
} from '@agents/tools'
import * as p from '@clack/prompts'
import { Command } from 'commander'

const program = new Command()

program.name('agents').description('CLI for running AI agents').version('0.1.0')

program
  .command('chat')
  .description('Start an interactive chat with an AI assistant')
  .option('-p, --provider <type>', 'LLM provider (anthropic, openai, ollama)', 'anthropic')
  .option('-m, --model <name>', 'Model name')
  .option('-v, --verbose', 'Enable verbose output')
  .action(async (options) => {
    p.intro('AI Assistant')

    const provider = createProvider({
      type: options.provider as ProviderType,
      config: options.model ? { model: options.model } : undefined,
    })

    const agent = createAssistantAgent(provider, {
      verbose: options.verbose,
      toolsConfig: {
        calculator: true,
        httpFetch: true,
      },
    })

    p.log.info('Type your message and press Enter. Type "exit" to quit.')

    while (true) {
      const input = await p.text({
        message: 'You:',
        placeholder: 'Ask me anything...',
      })

      if (p.isCancel(input) || input === 'exit') {
        p.outro('Goodbye!')
        break
      }

      const spinner = p.spinner()
      spinner.start('Thinking...')

      try {
        const result = await agent.chat(input as string)
        spinner.stop('Done')

        console.log(`\nAssistant: ${result.answer}\n`)

        if (result.toolCalls.length > 0) {
          p.log.info(`Used ${result.toolCalls.length} tool(s)`)
        }
      } catch (error) {
        spinner.stop('Error')
        p.log.error(error instanceof Error ? error.message : 'Unknown error')
      }
    }
  })

program
  .command('research')
  .description('Research a topic using web search')
  .argument('<query>', 'Research query')
  .option('-p, --provider <type>', 'LLM provider', 'openai')
  .option('-m, --model <name>', 'Model name')
  .option('-v, --verbose', 'Enable verbose output')
  .action(async (query, options) => {
    p.intro('Research Agent')

    const provider = createProvider({
      type: options.provider as ProviderType,
      config: options.model ? { model: options.model } : undefined,
    })

    const agent = createResearchAgent(provider, {
      verbose: options.verbose,
    })

    const spinner = p.spinner()
    spinner.start('Researching...')

    try {
      const result = await agent.research(query)
      spinner.stop('Done')

      console.log(`\n${result.answer}\n`)

      if (result.toolCalls.length > 0) {
        p.log.info(`Made ${result.toolCalls.length} search(es)`)
      }
    } catch (error) {
      spinner.stop('Error')
      p.log.error(error instanceof Error ? error.message : 'Unknown error')
    }

    p.outro('Research complete')
  })

program
  .command('run')
  .description('Run a task with a ReAct agent')
  .argument('<task>', 'Task to perform')
  .option('-p, --provider <type>', 'LLM provider', 'openai')
  .option('-m, --model <name>', 'Model name')
  .option(
    '-t, --tools <tools>',
    'Comma-separated list of tools (calculator,search,fetch)',
    'calculator,fetch',
  )
  .option('-v, --verbose', 'Enable verbose output')
  .action(async (task, options) => {
    p.intro('ReAct Agent')

    const provider = createProvider({
      type: options.provider as ProviderType,
      config: options.model ? { model: options.model } : undefined,
    })

    // Build tools based on options
    const toolNames = options.tools.split(',').map((t: string) => t.trim())
    const tools = []

    if (toolNames.includes('calculator')) {
      tools.push(createCalculatorTool({ verbose: options.verbose }))
    }
    if (toolNames.includes('search')) {
      tools.push(createWebSearchTool({ verbose: options.verbose }))
    }
    if (toolNames.includes('fetch')) {
      tools.push(createHttpFetchTool({ verbose: options.verbose }))
    }

    const agent = createReActAgent(provider, tools, {
      verbose: options.verbose,
    })

    const spinner = p.spinner()
    spinner.start('Working...')

    try {
      const result = await agent.run(task)
      spinner.stop('Done')

      console.log(`\n${result.answer}\n`)

      if (options.verbose && result.toolCalls.length > 0) {
        p.log.info(`Tool calls: ${result.toolCalls.map((c) => c.name).join(', ')}`)
      }
    } catch (error) {
      spinner.stop('Error')
      p.log.error(error instanceof Error ? error.message : 'Unknown error')
    }

    p.outro('Task complete')
  })

program
  .command('calc')
  .description('Evaluate a mathematical expression')
  .argument('<expression>', 'Math expression')
  .action(async (expression) => {
    const tool = createCalculatorTool()
    const result = (await tool.execute({ expression })) as ToolResultWrapper<number>

    if (result.success) {
      console.log(result.data)
    } else {
      console.error(`Error: ${result.error}`)
      process.exit(1)
    }
  })

program.parse()
