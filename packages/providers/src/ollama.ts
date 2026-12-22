import type { ToolCall, ToolDefinition } from '@agents/core'
import { AIMessage, type BaseMessage } from '@langchain/core/messages'
import { ChatOllama } from '@langchain/ollama'
import type { GenerationResult, OllamaConfig, Provider, ProviderCapabilities } from './types.js'

/**
 * Ollama local LLM provider implementation
 */
export class OllamaProvider implements Provider {
  readonly name = 'ollama'
  readonly capabilities: ProviderCapabilities
  private client: ChatOllama

  constructor(config: OllamaConfig) {
    this.client = new ChatOllama({
      model: config.model,
      baseUrl: config.baseUrl ?? 'http://localhost:11434',
      temperature: config.temperature ?? 0.7,
      ...(config.maxTokens !== undefined && { numPredict: config.maxTokens }),
      ...(config.keepAlive !== undefined && { keepAlive: config.keepAlive }),
    })

    // Ollama capabilities depend on the model
    // Most modern models support these features
    this.capabilities = {
      toolCalling: true, // Supported in newer Ollama versions
      streaming: true,
      vision: config.model.includes('llava') || config.model.includes('vision'),
      maxContextLength: 8192, // Varies by model
    }
  }

  async generate(messages: BaseMessage[]): Promise<BaseMessage> {
    const response = await this.client.invoke(messages)
    return response
  }

  async generateWithTools(
    messages: BaseMessage[],
    tools: ToolDefinition[],
  ): Promise<GenerationResult> {
    // Convert tool definitions to Ollama format
    const ollamaTools = tools.map((tool) => ({
      type: 'function' as const,
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    }))

    // Bind tools to the model
    const modelWithTools = this.client.bindTools(ollamaTools)
    const response = await modelWithTools.invoke(messages)

    // Extract tool calls
    const toolCalls: ToolCall[] = []
    if (response.tool_calls && response.tool_calls.length > 0) {
      for (const tc of response.tool_calls) {
        toolCalls.push({
          id: tc.id ?? crypto.randomUUID(),
          name: tc.name,
          args: tc.args as Record<string, unknown>,
        })
      }
    }

    return {
      message: response,
      toolCalls,
    }
  }

  async *stream(messages: BaseMessage[]): AsyncIterable<string> {
    const stream = await this.client.stream(messages)
    for await (const chunk of stream) {
      const content = chunk.content
      if (typeof content === 'string') {
        yield content
      }
    }
  }
}

/**
 * Create an Ollama provider with common defaults
 */
export function createOllama(config: Partial<OllamaConfig> = {}): OllamaProvider {
  return new OllamaProvider({
    model: 'llama3.2',
    ...config,
  })
}
