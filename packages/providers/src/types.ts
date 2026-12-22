import type { ToolCall, ToolDefinition } from '@agents/core'
import type { BaseMessage } from '@langchain/core/messages'

/**
 * Common configuration for all providers
 */
export interface ProviderConfig {
  /** API key for the provider */
  apiKey?: string
  /** Model identifier */
  model: string
  /** Temperature for generation (0-2) */
  temperature?: number
  /** Maximum tokens to generate */
  maxTokens?: number
  /** Base URL for the API (useful for proxies) */
  baseUrl?: string
  /** Request timeout in milliseconds */
  timeout?: number
}

/**
 * OpenAI-specific configuration
 */
export interface OpenAIConfig extends ProviderConfig {
  /** Organization ID */
  organization?: string
}

/**
 * Anthropic-specific configuration
 */
export interface AnthropicConfig extends ProviderConfig {
  /** Anthropic API version */
  apiVersion?: string
  /** Reasoning effort. Current Claude models ignore `temperature`; tune this instead. */
  effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max'
  /** Enable server-side refusal fallback (default: true) */
  fallbacks?: boolean
}

/**
 * Ollama-specific configuration
 */
export interface OllamaConfig extends ProviderConfig {
  /** Ollama server URL (default: http://localhost:11434) */
  baseUrl?: string
  /** Keep model loaded in memory */
  keepAlive?: string
}

/**
 * Generation result with optional tool calls
 */
export interface GenerationResult {
  message: BaseMessage
  toolCalls: ToolCall[]
  usage?: {
    promptTokens: number
    completionTokens: number
    totalTokens: number
  }
}

/**
 * Provider capabilities
 */
export interface ProviderCapabilities {
  /** Supports function/tool calling */
  toolCalling: boolean
  /** Supports streaming */
  streaming: boolean
  /** Supports vision/images */
  vision: boolean
  /** Maximum context length */
  maxContextLength: number
}

/**
 * Provider interface extending LLMProvider with additional features
 */
export interface Provider {
  /** Provider name */
  readonly name: string
  /** Provider capabilities */
  readonly capabilities: ProviderCapabilities
  /** Generate a response */
  generate(messages: BaseMessage[]): Promise<BaseMessage>
  /** Generate with tool calling */
  generateWithTools(messages: BaseMessage[], tools: ToolDefinition[]): Promise<GenerationResult>
  /** Stream a response */
  stream(messages: BaseMessage[]): AsyncIterable<string>
}
