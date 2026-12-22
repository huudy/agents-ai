import {
  Agent,
  type AgentConfig,
  type AgentResult,
  type RunOptions,
  createToolExecutor,
} from '@agents/core'
import type { ToolRegistration } from '@agents/core'
import type { Provider } from '@agents/providers'
import { type CreateAllToolsConfig, createTools } from '@agents/tools'

/**
 * Assistant Agent configuration
 */
export interface AssistantAgentConfig {
  /** Agent name */
  name?: string
  /** Custom system prompt */
  systemPrompt?: string
  /** Maximum iterations */
  maxIterations?: number
  /** Tools configuration */
  toolsConfig?: CreateAllToolsConfig
  /** Custom tools to add */
  customTools?: ToolRegistration[]
  /** Enable verbose logging */
  verbose?: boolean
}

/**
 * Default assistant system prompt
 */
const ASSISTANT_SYSTEM_PROMPT = `You are a helpful AI assistant capable of performing various tasks.

Your capabilities include:
- Answering questions and providing explanations
- Performing calculations and mathematical operations
- Searching the web for information
- Fetching content from URLs
- Reading and writing files

Guidelines:
- Be helpful, accurate, and concise
- Use tools when they would help you provide better answers
- Explain your reasoning when solving complex problems
- Ask for clarification if a request is ambiguous
- Admit when you don't know something`

/**
 * General-purpose Assistant Agent
 */
export class AssistantAgent {
  private agent: Agent
  private config: AssistantAgentConfig

  constructor(provider: Provider, config: AssistantAgentConfig = {}) {
    this.config = {
      name: 'assistant',
      maxIterations: 10,
      verbose: false,
      ...config,
    }

    const systemPrompt = config.systemPrompt
      ? `${ASSISTANT_SYSTEM_PROMPT}\n\nAdditional Instructions:\n${config.systemPrompt}`
      : ASSISTANT_SYSTEM_PROMPT

    // Build tools
    const defaultTools = createTools({
      calculator: true,
      httpFetch: true,
      fileOps: false, // Disabled by default for safety
      webSearch: false, // Requires API key
      verbose: config.verbose,
      ...config.toolsConfig,
    })

    const tools = [...defaultTools, ...(config.customTools ?? [])]

    const agentConfig: AgentConfig = {
      name: this.config.name ?? 'assistant',
      systemPrompt,
      tools: tools.map((t) => t.definition),
      maxIterations: this.config.maxIterations,
      verbose: this.config.verbose,
    }

    const toolExecutor = createToolExecutor(tools)

    this.agent = new Agent(agentConfig, provider, toolExecutor)
  }

  /**
   * Chat with the assistant
   */
  async chat(message: string, options?: Partial<RunOptions>): Promise<AgentResult> {
    return this.agent.run({
      input: message,
      ...options,
    })
  }

  /**
   * Ask a question
   */
  async ask(question: string): Promise<string> {
    const result = await this.chat(question)
    return result.answer
  }

  /**
   * Execute a task
   */
  async execute(task: string, options?: Partial<RunOptions>): Promise<AgentResult> {
    const input = `Please complete the following task:\n\n${task}`
    return this.agent.run({
      input,
      ...options,
    })
  }

  /**
   * Get agent configuration
   */
  getConfig(): AssistantAgentConfig {
    return { ...this.config }
  }
}

/**
 * Create an assistant agent
 */
export function createAssistantAgent(
  provider: Provider,
  config?: AssistantAgentConfig,
): AssistantAgent {
  return new AssistantAgent(provider, config)
}
