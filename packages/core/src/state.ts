import { Annotation, messagesStateReducer } from '@langchain/langgraph'
import type { BaseMessage } from '@langchain/core/messages'
import type { ToolCall, ToolResult } from './types.js'

/**
 * LangGraph state annotation for agent state
 * Defines how state is updated throughout the agent's execution
 */
export const AgentStateAnnotation = Annotation.Root({
  /** Messages with built-in reducer for appending */
  messages: Annotation<BaseMessage[]>({
    reducer: messagesStateReducer,
    default: () => [],
  }),

  /** Current step in Think-Act-Observe loop */
  currentStep: Annotation<'think' | 'act' | 'observe' | 'done'>({
    reducer: (_, next) => next,
    default: () => 'think',
  }),

  /** Pending tool calls */
  pendingToolCalls: Annotation<ToolCall[]>({
    reducer: (_, next) => next,
    default: () => [],
  }),

  /** Tool execution results */
  toolResults: Annotation<ToolResult[]>({
    reducer: (current, next) => [...current, ...next],
    default: () => [],
  }),

  /** Final answer when complete */
  finalAnswer: Annotation<string | undefined>({
    reducer: (_, next) => next,
    default: () => undefined,
  }),

  /** Iteration counter */
  iterations: Annotation<number>({
    reducer: (_, next) => next,
    default: () => 0,
  }),

  /** Max iterations allowed */
  maxIterations: Annotation<number>({
    reducer: (_, next) => next,
    default: () => 10,
  }),

  /** Error state */
  error: Annotation<string | undefined>({
    reducer: (_, next) => next,
    default: () => undefined,
  }),
})

export type AgentStateType = typeof AgentStateAnnotation.State

/**
 * Create initial agent state
 */
export function createInitialState(
  maxIterations = 10
): Partial<AgentStateType> {
  return {
    messages: [],
    currentStep: 'think',
    pendingToolCalls: [],
    toolResults: [],
    finalAnswer: undefined,
    iterations: 0,
    maxIterations,
    error: undefined,
  }
}
