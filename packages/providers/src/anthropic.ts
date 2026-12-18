import { ChatAnthropic } from '@langchain/anthropic'
import { AIMessage, type BaseMessage } from '@langchain/core/messages'
import type { ToolDefinition, ToolCall } from '@agents/core'
import type {
  AnthropicConfig,
  Provider,
  ProviderCapabilities,
  GenerationResult,
} from './types.js'

/**
 * Anthropic Claude provider implementation
 */
export class AnthropicProvider implements Provider {
  readonly name = 'anthropic'
  readonly capabilities: ProviderCapabilities
  private client: ChatAnthropic

  constructor(config: AnthropicConfig) {
    this.client = new ChatAnthropic({
      anthropicApiKey: config.apiKey ?? process.env['ANTHROPIC_API_KEY'],
      modelName: config.model,
      temperature: config.temperature ?? 0.7,
      maxTokens: config.maxTokens ?? 4096,
      clientOptions: {
        baseURL: config.baseUrl,
        timeout: config.timeout,
      },
    })

    // Set capabilities based on model
    const isSonnet = config.model.includes('sonnet')
    const isOpus = config.model.includes('opus')
    this.capabilities = {
      toolCalling: true,
      streaming: true,
      vision: true, // All Claude 3+ models support vision
      maxContextLength: 200000,
    }
  }

  async generate(messages: BaseMessage[]): Promise<BaseMessage> {
    const response = await this.client.invoke(messages)
    return response
  }

  async generateWithTools(
    messages: BaseMessage[],
    tools: ToolDefinition[]
  ): Promise<GenerationResult> {
    // Convert tool definitions to Anthropic format
    const anthropicTools = tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.parameters,
    }))

    // Bind tools to the model
    const modelWithTools = this.client.bindTools(anthropicTools)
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
 * Create an Anthropic provider with common defaults
 */
export function createAnthropic(
  config: Partial<AnthropicConfig> = {}
): AnthropicProvider {
  return new AnthropicProvider({
    model: 'claude-sonnet-4-5-20250929',
    temperature: 0.7,
    ...config,
  })
}
