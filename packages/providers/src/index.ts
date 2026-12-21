// Types
export type {
  ProviderConfig,
  OpenAIConfig,
  AnthropicConfig,
  OllamaConfig,
  GenerationResult,
  ProviderCapabilities,
  Provider,
} from './types.js'

// Providers
export { OpenAIProvider, createOpenAI } from './openai.js'
export {
  AnthropicProvider,
  createAnthropic,
  DEFAULT_ANTHROPIC_MODEL,
  fromAnthropicResponse,
  toAnthropicMessages,
} from './anthropic.js'
export type { AnthropicMessagesClient } from './anthropic.js'
export { OllamaProvider, createOllama } from './ollama.js'

import { createAnthropic } from './anthropic.js'
import { createOllama } from './ollama.js'
import { createOpenAI } from './openai.js'
// Re-export a unified create function
import type { AnthropicConfig, OllamaConfig, OpenAIConfig, ProviderConfig } from './types.js'

export type ProviderType = 'openai' | 'anthropic' | 'ollama'

export interface CreateProviderOptions {
  type: ProviderType
  config?: Partial<ProviderConfig> | undefined
}

/**
 * Create a provider by type
 */
export function createProvider(options: CreateProviderOptions) {
  switch (options.type) {
    case 'openai':
      return createOpenAI(options.config as Partial<OpenAIConfig>)
    case 'anthropic':
      return createAnthropic(options.config as Partial<AnthropicConfig>)
    case 'ollama':
      return createOllama(options.config as Partial<OllamaConfig>)
    default:
      throw new Error(`Unknown provider type: ${options.type}`)
  }
}
