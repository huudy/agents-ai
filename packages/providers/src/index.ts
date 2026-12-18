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
export { AnthropicProvider, createAnthropic } from './anthropic.js'
export { OllamaProvider, createOllama } from './ollama.js'

// Re-export a unified create function
import type { ProviderConfig } from './types.js'
import { createOpenAI, type OpenAIConfig } from './openai.js'
import { createAnthropic, type AnthropicConfig } from './anthropic.js'
import { createOllama, type OllamaConfig } from './ollama.js'

export type ProviderType = 'openai' | 'anthropic' | 'ollama'

export interface CreateProviderOptions {
  type: ProviderType
  config?: Partial<ProviderConfig>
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
