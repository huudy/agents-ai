import type { ToolCall, ToolDefinition } from '@agents/core'
import { AIMessage, type BaseMessage } from '@langchain/core/messages'
import { ChatOpenAI } from '@langchain/openai'
import type { GenerationResult, OpenAIConfig, Provider, ProviderCapabilities } from './types.js'

/**
 * OpenAI provider implementation
 */
export class OpenAIProvider implements Provider {
  readonly name = 'openai'
  readonly capabilities: ProviderCapabilities
  private client: ChatOpenAI

  constructor(config: OpenAIConfig) {
    const apiKey = config.apiKey ?? process.env['OPENAI_API_KEY']
    this.client = new ChatOpenAI({
      ...(apiKey !== undefined && { openAIApiKey: apiKey }),
      modelName: config.model,
      temperature: config.temperature ?? 0.7,
      ...(config.maxTokens !== undefined && { maxTokens: config.maxTokens }),
      configuration: {
        ...(config.baseUrl !== undefined && { baseURL: config.baseUrl }),
        ...(config.organization !== undefined && { organization: config.organization }),
      },
      ...(config.timeout !== undefined && { timeout: config.timeout }),
    })

    // Set capabilities based on model
    const isGPT4 = config.model.includes('gpt-4')
    this.capabilities = {
      toolCalling: true,
      streaming: true,
      vision: isGPT4 && config.model.includes('vision'),
      maxContextLength: isGPT4 ? 128000 : 16385,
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
    // Convert tool definitions to OpenAI format
    const openAITools = tools.map((tool) => ({
      type: 'function' as const,
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    }))

    // Bind tools to the model
    const modelWithTools = this.client.bindTools(openAITools)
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
 * Create an OpenAI provider with common defaults
 */
export function createOpenAI(config: Partial<OpenAIConfig> = {}): OpenAIProvider {
  return new OpenAIProvider({
    model: 'gpt-4-turbo-preview',
    temperature: 0.7,
    ...config,
  })
}
