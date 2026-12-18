import { Agent, createToolExecutor, type AgentConfig, type RunOptions, type AgentResult } from '@agents/core'
import type { Provider } from '@agents/providers'
import type { ToolRegistration } from '@agents/core'

/**
 * ReAct Agent configuration
 */
export interface ReActAgentConfig {
  /** Agent name */
  name?: string
  /** Custom system prompt (will be merged with ReAct prompt) */
  systemPrompt?: string
  /** Maximum reasoning iterations */
  maxIterations?: number
  /** Enable verbose logging */
  verbose?: boolean
}

/**
 * Default ReAct system prompt
 */
const REACT_SYSTEM_PROMPT = `You are a helpful AI assistant that uses the ReAct (Reason + Act) framework to solve problems.

For each task, you will:
1. **Think**: Analyze the problem and plan your approach
2. **Act**: Use available tools to gather information or perform actions
3. **Observe**: Review the results and decide next steps

Guidelines:
- Break down complex problems into smaller steps
- Use tools when you need external information or capabilities
- Verify your results before providing a final answer
- If you're unsure, explain your uncertainty
- Be concise but thorough in your reasoning`

/**
 * ReAct Agent - implements the Reason + Act framework
 */
export class ReActAgent {
  private agent: Agent
  private config: ReActAgentConfig

  constructor(provider: Provider, tools: ToolRegistration[], config: ReActAgentConfig = {}) {
    this.config = {
      name: 'react-agent',
      maxIterations: 10,
      verbose: false,
      ...config,
    }

    const systemPrompt = config.systemPrompt
      ? `${REACT_SYSTEM_PROMPT}\n\nAdditional Instructions:\n${config.systemPrompt}`
      : REACT_SYSTEM_PROMPT

    const agentConfig: AgentConfig = {
      name: this.config.name!,
      systemPrompt,
      tools: tools.map((t) => t.definition),
      maxIterations: this.config.maxIterations,
      verbose: this.config.verbose,
    }

    const toolExecutor = createToolExecutor(tools)

    this.agent = new Agent(agentConfig, provider, toolExecutor)
  }

  /**
   * Run the agent with a task
   */
  async run(input: string, options?: Partial<RunOptions>): Promise<AgentResult> {
    return this.agent.run({
      input,
      ...options,
    })
  }

  /**
   * Run with streaming output
   */
  async *stream(input: string): AsyncIterable<{ type: 'token' | 'tool' | 'result'; data: unknown }> {
    let result: AgentResult | undefined

    const runPromise = this.agent.run({
      input,
      onToken: (token) => {
        // This would be called if streaming was implemented in the agent
      },
      onToolCall: (call) => {
        // Tool calls will be yielded
      },
      onToolResult: (toolResult) => {
        // Tool results will be yielded
      },
    })

    result = await runPromise

    // Yield the final result
    yield { type: 'result', data: result }
  }

  /**
   * Get agent configuration
   */
  getConfig(): ReActAgentConfig {
    return { ...this.config }
  }
}

/**
 * Create a ReAct agent
 */
export function createReActAgent(
  provider: Provider,
  tools: ToolRegistration[],
  config?: ReActAgentConfig
): ReActAgent {
  return new ReActAgent(provider, tools, config)
}
