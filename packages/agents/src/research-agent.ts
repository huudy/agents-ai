import {
  Agent,
  type AgentConfig,
  type AgentResult,
  type RunOptions,
  createToolExecutor,
} from '@agents/core'
import type { ToolRegistration } from '@agents/core'
import type { Provider } from '@agents/providers'
import { type WebSearchConfig, createHttpFetchTool, createWebSearchTool } from '@agents/tools'

/**
 * Research Agent configuration
 */
export interface ResearchAgentConfig {
  /** Agent name */
  name?: string
  /** Custom system prompt */
  systemPrompt?: string
  /** Maximum iterations */
  maxIterations?: number
  /** Web search configuration */
  webSearchConfig?: WebSearchConfig
  /** Enable verbose logging */
  verbose?: boolean
  /** Additional tools beyond search and fetch */
  additionalTools?: ToolRegistration[]
}

/**
 * Default research system prompt
 */
const RESEARCH_SYSTEM_PROMPT = `You are a research assistant specialized in gathering and synthesizing information from the web.

Your approach:
1. **Understand**: Clarify the research question and identify key aspects
2. **Search**: Use web search to find relevant sources
3. **Verify**: Cross-reference information from multiple sources
4. **Synthesize**: Combine findings into a coherent response

Guidelines:
- Always cite your sources when presenting information
- Distinguish between facts and opinions
- Acknowledge when information is uncertain or conflicting
- Provide balanced perspectives on controversial topics
- Be thorough but concise in your final response

When searching:
- Start with broad queries, then refine based on results
- Look for authoritative sources (academic, official, reputable news)
- Consider multiple perspectives on the topic`

/**
 * Research Agent - specialized for web research tasks
 */
export class ResearchAgent {
  private agent: Agent
  private config: ResearchAgentConfig

  constructor(provider: Provider, config: ResearchAgentConfig = {}) {
    this.config = {
      name: 'research-agent',
      maxIterations: 15,
      verbose: false,
      ...config,
    }

    const systemPrompt = config.systemPrompt
      ? `${RESEARCH_SYSTEM_PROMPT}\n\nAdditional Instructions:\n${config.systemPrompt}`
      : RESEARCH_SYSTEM_PROMPT

    // Build tools for research
    const tools: ToolRegistration[] = [
      createWebSearchTool(config.webSearchConfig),
      createHttpFetchTool({ verbose: config.verbose }),
      ...(config.additionalTools ?? []),
    ]

    const agentConfig: AgentConfig = {
      name: this.config.name ?? 'research-agent',
      systemPrompt,
      tools: tools.map((t) => t.definition),
      maxIterations: this.config.maxIterations,
      verbose: this.config.verbose,
    }

    const toolExecutor = createToolExecutor(tools)

    this.agent = new Agent(agentConfig, provider, toolExecutor)
  }

  /**
   * Research a topic
   */
  async research(query: string, options?: Partial<RunOptions>): Promise<AgentResult> {
    const input = `Research the following topic and provide a comprehensive summary:\n\n${query}`
    return this.agent.run({
      input,
      ...options,
    })
  }

  /**
   * Answer a factual question
   */
  async answer(question: string, options?: Partial<RunOptions>): Promise<AgentResult> {
    const input = `Answer the following question using web research:\n\n${question}`
    return this.agent.run({
      input,
      ...options,
    })
  }

  /**
   * Compare multiple topics
   */
  async compare(topics: string[], aspects?: string[]): Promise<AgentResult> {
    const aspectsText = aspects?.length
      ? `Compare them on these aspects: ${aspects.join(', ')}`
      : 'Compare their key features, pros, and cons'

    const input = `Research and compare the following:\n${topics.map((t, i) => `${i + 1}. ${t}`).join('\n')}\n\n${aspectsText}`

    return this.agent.run({ input })
  }

  /**
   * Get agent configuration
   */
  getConfig(): ResearchAgentConfig {
    return { ...this.config }
  }
}

/**
 * Create a research agent
 */
export function createResearchAgent(
  provider: Provider,
  config?: ResearchAgentConfig,
): ResearchAgent {
  return new ResearchAgent(provider, config)
}
