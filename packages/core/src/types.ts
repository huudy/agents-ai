import type { BaseMessage } from '@langchain/core/messages'
import { z } from 'zod'

/**
 * Tool definition schema
 */
export const ToolDefinitionSchema = z.object({
  name: z.string().describe('Unique identifier for the tool'),
  description: z.string().describe('What the tool does and when to use it'),
  parameters: z.record(z.any()).describe('JSON Schema for tool parameters'),
})

export type ToolDefinition = z.infer<typeof ToolDefinitionSchema>

/**
 * Tool call from the LLM
 */
export interface ToolCall {
  id: string
  name: string
  args: Record<string, unknown>
}

/**
 * Result from executing a tool
 */
export interface ToolResult {
  toolCallId: string
  name: string
  result: unknown
  error?: string
}

/**
 * Agent state for the Think-Act-Observe loop
 */
export interface AgentState {
  /** Conversation messages */
  messages: BaseMessage[]
  /** Current step in the reasoning process */
  currentStep: 'think' | 'act' | 'observe' | 'done'
  /** Pending tool calls to execute */
  pendingToolCalls: ToolCall[]
  /** Results from tool executions */
  toolResults: ToolResult[]
  /** Final answer when reasoning is complete */
  finalAnswer?: string
  /** Number of iterations completed */
  iterations: number
  /** Maximum iterations allowed */
  maxIterations: number
  /** Any error that occurred */
  error?: string
}

/**
 * Configuration for creating an agent
 */
export interface AgentConfig {
  /** Name of the agent */
  name: string
  /** System prompt defining agent behavior */
  systemPrompt: string
  /** Available tools for the agent */
  tools: ToolDefinition[]
  /** Maximum iterations before stopping */
  maxIterations?: number | undefined
  /** Whether to stream responses */
  streaming?: boolean | undefined
  /** Verbose logging */
  verbose?: boolean | undefined
}

/**
 * Options for running an agent
 */
export interface RunOptions {
  /** Input message or task */
  input: string
  /** Optional conversation history */
  history?: BaseMessage[]
  /** Override max iterations */
  maxIterations?: number
  /** Callback for streaming tokens */
  onToken?: (token: string) => void
  /** Callback for tool calls */
  onToolCall?: (call: ToolCall) => void
  /** Callback for tool results */
  onToolResult?: (result: ToolResult) => void
}

/**
 * Result from running an agent
 */
export interface AgentResult {
  /** Final answer from the agent */
  answer: string
  /** Full conversation history */
  messages: BaseMessage[]
  /** All tool calls made */
  toolCalls: ToolCall[]
  /** All tool results */
  toolResults: ToolResult[]
  /** Number of iterations used */
  iterations: number
  /** Whether the agent completed successfully */
  success: boolean
  /** Error message if failed */
  error?: string
}

/**
 * LLM provider interface
 */
export interface LLMProvider {
  /** Generate a response */
  generate(messages: BaseMessage[]): Promise<BaseMessage>
  /** Generate with tool calling */
  generateWithTools(
    messages: BaseMessage[],
    tools: ToolDefinition[],
  ): Promise<{ message: BaseMessage; toolCalls: ToolCall[] }>
  /** Stream a response */
  stream(messages: BaseMessage[]): AsyncIterable<string>
}

/**
 * Tool executor interface
 */
export interface ToolExecutor {
  /** Execute a tool call */
  execute(call: ToolCall): Promise<ToolResult>
  /** Check if a tool exists */
  has(name: string): boolean
  /** List available tools */
  list(): ToolDefinition[]
}
