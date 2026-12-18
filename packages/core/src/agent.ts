import { HumanMessage, SystemMessage } from '@langchain/core/messages'
import { createAgentGraph, createSystemMessage } from './graph.js'
import { createInitialState } from './state.js'
import type {
  AgentConfig,
  AgentResult,
  LLMProvider,
  RunOptions,
  ToolExecutor,
} from './types.js'

/**
 * Base Agent class that orchestrates the Think-Act-Observe loop
 */
export class Agent {
  private config: AgentConfig
  private llm: LLMProvider
  private tools: ToolExecutor
  private graph: ReturnType<typeof createAgentGraph>

  constructor(config: AgentConfig, llm: LLMProvider, tools: ToolExecutor) {
    this.config = {
      maxIterations: 10,
      streaming: false,
      verbose: false,
      ...config,
    }
    this.llm = llm
    this.tools = tools
    this.graph = createAgentGraph({
      llm: this.llm,
      tools: this.tools,
      config: this.config,
    })
  }

  /**
   * Run the agent with the given input
   */
  async run(options: RunOptions): Promise<AgentResult> {
    const { input, history = [], maxIterations, onToolCall, onToolResult } = options

    // Build initial messages
    const systemMessage = new SystemMessage({ content: this.config.systemPrompt })
    const toolsMessage = createSystemMessage(this.config)
    const userMessage = new HumanMessage({ content: input })

    const initialState = createInitialState(maxIterations ?? this.config.maxIterations)
    initialState.messages = [systemMessage, toolsMessage, ...history, userMessage]

    // Track all tool interactions
    const allToolCalls: typeof initialState.pendingToolCalls = []
    const allToolResults: typeof initialState.toolResults = []

    try {
      // Stream the graph execution
      const stream = await this.graph.stream(initialState)

      for await (const update of stream) {
        // Extract the node name and state update
        for (const [nodeName, nodeState] of Object.entries(update)) {
          const state = nodeState as Partial<typeof initialState>

          // Track tool calls
          if (state.pendingToolCalls && state.pendingToolCalls.length > 0) {
            for (const call of state.pendingToolCalls) {
              allToolCalls.push(call)
              onToolCall?.(call)
            }
          }

          // Track tool results
          if (state.toolResults && state.toolResults.length > 0) {
            for (const result of state.toolResults) {
              allToolResults.push(result)
              onToolResult?.(result)
            }
          }

          if (this.config.verbose) {
            console.log(`[${this.config.name}] Node: ${nodeName}`)
          }
        }
      }

      // Get final state
      const finalState = await this.graph.getState({ configurable: {} })
      const values = finalState.values as typeof initialState

      return {
        answer: values.finalAnswer ?? 'No answer generated',
        messages: values.messages ?? [],
        toolCalls: allToolCalls,
        toolResults: allToolResults,
        iterations: values.iterations ?? 0,
        success: !values.error,
        error: values.error,
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error'
      return {
        answer: `Agent execution failed: ${errorMessage}`,
        messages: [],
        toolCalls: allToolCalls,
        toolResults: allToolResults,
        iterations: 0,
        success: false,
        error: errorMessage,
      }
    }
  }

  /**
   * Get agent configuration
   */
  getConfig(): AgentConfig {
    return { ...this.config }
  }

  /**
   * Get available tools
   */
  getTools() {
    return this.tools.list()
  }
}
