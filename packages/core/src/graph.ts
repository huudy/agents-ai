import { AIMessage, HumanMessage, ToolMessage } from '@langchain/core/messages'
import { END, START, StateGraph } from '@langchain/langgraph'
import { AgentStateAnnotation, type AgentStateType } from './state.js'
import type { AgentConfig, LLMProvider, ToolCall, ToolExecutor } from './types.js'

export interface GraphConfig {
  llm: LLMProvider
  tools: ToolExecutor
  config: AgentConfig
}

/**
 * Think node - LLM reasons about the current state
 */
function createThinkNode({ llm, tools, config }: GraphConfig) {
  return async (state: AgentStateType): Promise<Partial<AgentStateType>> => {
    if (config.verbose) {
      console.log(`[Think] Iteration ${state.iterations + 1}`)
    }

    // Check iteration limit
    if (state.iterations >= state.maxIterations) {
      return {
        currentStep: 'done',
        error: 'Max iterations reached',
        finalAnswer: 'I was unable to complete the task within the iteration limit.',
      }
    }

    try {
      const toolDefs = tools.list()
      const { message, toolCalls } = await llm.generateWithTools(state.messages, toolDefs)

      if (toolCalls.length > 0) {
        // LLM wants to use tools
        return {
          messages: [message],
          pendingToolCalls: toolCalls,
          currentStep: 'act',
          iterations: state.iterations + 1,
        }
      }

      // LLM provided a final answer
      const content = typeof message.content === 'string' ? message.content : ''
      return {
        messages: [message],
        currentStep: 'done',
        finalAnswer: content,
        iterations: state.iterations + 1,
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error'
      return {
        currentStep: 'done',
        error: errorMessage,
        finalAnswer: `Error during reasoning: ${errorMessage}`,
      }
    }
  }
}

/**
 * Act node - Execute pending tool calls
 */
function createActNode({ tools, config }: GraphConfig) {
  return async (state: AgentStateType): Promise<Partial<AgentStateType>> => {
    if (config.verbose) {
      console.log(`[Act] Executing ${state.pendingToolCalls.length} tool(s)`)
    }

    const results = await Promise.all(
      state.pendingToolCalls.map(async (call) => {
        try {
          return await tools.execute(call)
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : 'Unknown error'
          return {
            toolCallId: call.id,
            name: call.name,
            result: null,
            error: errorMessage,
          }
        }
      }),
    )

    // Create tool messages for the results
    const toolMessages = results.map(
      (result) =>
        new ToolMessage({
          tool_call_id: result.toolCallId,
          name: result.name,
          content: result.error ? `Error: ${result.error}` : JSON.stringify(result.result),
        }),
    )

    return {
      messages: toolMessages,
      toolResults: results,
      pendingToolCalls: [],
      currentStep: 'observe',
    }
  }
}

/**
 * Observe node - Process tool results and decide next step
 */
function createObserveNode({ config }: GraphConfig) {
  return async (state: AgentStateType): Promise<Partial<AgentStateType>> => {
    if (config.verbose) {
      console.log(`[Observe] Processing ${state.toolResults.length} result(s)`)
    }

    // Check for errors in tool results
    const errors = state.toolResults.filter((r) => r.error)
    if (errors.length > 0 && config.verbose) {
      console.log(`[Observe] ${errors.length} tool(s) had errors`)
    }

    // Continue to think about the results
    return {
      currentStep: 'think',
    }
  }
}

/**
 * Router - Determine the next node based on current step
 */
function routeStep(state: AgentStateType): string {
  switch (state.currentStep) {
    case 'think':
      return 'think'
    case 'act':
      return 'act'
    case 'observe':
      return 'observe'
    case 'done':
      return END
    default:
      return END
  }
}

/**
 * Create the agent graph
 */
export function createAgentGraph(graphConfig: GraphConfig) {
  const graph = new StateGraph(AgentStateAnnotation)
    .addNode('think', createThinkNode(graphConfig))
    .addNode('act', createActNode(graphConfig))
    .addNode('observe', createObserveNode(graphConfig))
    .addEdge(START, 'think')
    .addConditionalEdges('think', routeStep)
    .addEdge('act', 'observe')
    .addConditionalEdges('observe', routeStep)

  return graph.compile()
}

/**
 * Build a text listing of the agent's tools.
 *
 * @deprecated Providers receive tools natively, so `Agent` no longer sends this.
 * Kept for backward compatibility with custom graphs.
 */
export function createSystemMessage(config: AgentConfig): HumanMessage {
  const toolDescriptions = config.tools.map((t) => `- ${t.name}: ${t.description}`).join('\n')

  const systemContent = `${config.systemPrompt}

You have access to the following tools:
${toolDescriptions}

When you need to use a tool, respond with a tool call. When you have enough information to answer, provide your final response directly.

Think step by step and use tools when needed to gather information or perform actions.`

  return new HumanMessage({ content: systemContent })
}
