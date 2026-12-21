import { HumanMessage, SystemMessage } from '@langchain/core/messages'
import { createAgentGraph } from './graph.js'
import { type AgentStateType, createInitialState } from './state.js'
import type {
  AgentConfig,
  AgentResult,
  LLMProvider,
  RunOptions,
  ToolCall,
  ToolExecutor,
  ToolResult,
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

    // Tools are passed natively to the provider, so the system prompt is sent once.
    const systemMessage = new SystemMessage({ content: this.config.systemPrompt })
    const userMessage = new HumanMessage({ content: input })

    const initialState = createInitialState(maxIterations ?? this.config.maxIterations)
    initialState.messages = [systemMessage, ...history, userMessage]

    const allToolCalls: ToolCall[] = []
    const allToolResults: ToolResult[] = []

    try {
      // "values" mode yields the full state after every step; the last one is the final state.
      // (The graph has no checkpointer, so graph.getState() is not available.)
      const stream = await this.graph.stream(initialState, { streamMode: 'values' })
      let finalState: AgentStateType | undefined

      for await (const state of stream) {
        if (state.currentStep === 'act') {
          for (const call of state.pendingToolCalls) {
            allToolCalls.push(call)
            onToolCall?.(call)
          }
        }
        for (const result of state.toolResults.slice(allToolResults.length)) {
          allToolResults.push(result)
          onToolResult?.(result)
        }
        if (this.config.verbose) {
          console.log(`[${this.config.name}] step: ${state.currentStep}`)
        }
        finalState = state
      }

      if (!finalState) throw new Error('Agent graph produced no state')

      return {
        answer: finalState.finalAnswer ?? 'No answer generated',
        messages: finalState.messages,
        toolCalls: allToolCalls,
        toolResults: allToolResults,
        iterations: finalState.iterations,
        success: !finalState.error,
        ...(finalState.error !== undefined && { error: finalState.error }),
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
