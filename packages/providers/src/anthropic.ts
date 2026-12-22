import type { ToolCall, ToolDefinition } from '@agents/core'
import Anthropic from '@anthropic-ai/sdk'
import { AIMessage, type BaseMessage } from '@langchain/core/messages'
import type { AnthropicConfig, GenerationResult, Provider, ProviderCapabilities } from './types.js'

/** Default model. Override per instance or with the ANTHROPIC_MODEL env var. */
export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5'

/**
 * Raw Anthropic content is kept on the AIMessage so that thinking and tool_use
 * blocks can be replayed unchanged on the next turn (the API requires this).
 */
const RAW_CONTENT_KEY = 'anthropicContent'

type BetaMessage = Anthropic.Beta.BetaMessage
type BetaMessageParam = Anthropic.Beta.BetaMessageParam
type BetaContentBlockParam = Anthropic.Beta.BetaContentBlockParam

/** Minimal surface of the SDK client the provider uses; lets tests inject a fake. */
export interface AnthropicMessagesClient {
  beta: {
    messages: {
      create(params: Anthropic.Beta.MessageCreateParamsNonStreaming): PromiseLike<BetaMessage>
    }
  }
}

/**
 * Anthropic Claude provider built on the official `@anthropic-ai/sdk`.
 *
 * Sampling parameters (temperature/top_p/top_k) are intentionally not sent:
 * current Claude models reject them. Depth is controlled with `effort` instead.
 */
export class AnthropicProvider implements Provider {
  readonly name = 'anthropic'
  readonly capabilities: ProviderCapabilities = {
    toolCalling: true,
    streaming: true,
    vision: true,
    maxContextLength: 1_000_000,
  }

  private readonly client: AnthropicMessagesClient
  private readonly model: string
  private readonly maxTokens: number
  private readonly effort: AnthropicConfig['effort']
  private readonly fallbacks: boolean

  constructor(config: AnthropicConfig, client?: AnthropicMessagesClient) {
    this.model = config.model
    this.maxTokens = config.maxTokens ?? 16_000
    this.effort = config.effort
    this.fallbacks = config.fallbacks ?? true
    this.client =
      client ??
      new Anthropic({
        ...(config.apiKey !== undefined && { apiKey: config.apiKey }),
        ...(config.baseUrl !== undefined && { baseURL: config.baseUrl }),
        ...(config.timeout !== undefined && { timeout: config.timeout }),
      })
  }

  async generate(messages: BaseMessage[]): Promise<BaseMessage> {
    const { message } = await this.generateWithTools(messages, [])
    return message
  }

  async generateWithTools(
    messages: BaseMessage[],
    tools: ToolDefinition[],
  ): Promise<GenerationResult> {
    const { system, messages: apiMessages } = toAnthropicMessages(messages)

    const response = await this.client.beta.messages.create({
      model: this.model,
      max_tokens: this.maxTokens,
      messages: apiMessages,
      ...(system && { system }),
      ...(tools.length > 0 && {
        tools: tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          input_schema: tool.parameters as Anthropic.Beta.BetaTool.InputSchema,
        })),
      }),
      ...(this.effort && { output_config: { effort: this.effort } }),
      // Server-side fallback: if the model declines, the API retries on a fallback model.
      ...(this.fallbacks && {
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default' as const,
      }),
    })

    return fromAnthropicResponse(response)
  }

  async *stream(messages: BaseMessage[]): AsyncIterable<string> {
    // Single code path: yields the full reply once. Apps that need token-level
    // streaming should call the SDK's `messages.stream()` directly.
    const message = await this.generate(messages)
    if (typeof message.content === 'string') yield message.content
  }
}

/**
 * Convert LangChain messages to the Messages API shape.
 * System messages are hoisted; consecutive user-side blocks (tool results) are merged into one turn.
 */
export function toAnthropicMessages(messages: BaseMessage[]): {
  system: string | undefined
  messages: BetaMessageParam[]
} {
  const systemParts: string[] = []
  const out: BetaMessageParam[] = []

  const pushUserBlocks = (blocks: BetaContentBlockParam[]) => {
    const last = out[out.length - 1]
    if (last && last.role === 'user' && Array.isArray(last.content)) {
      last.content.push(...blocks)
    } else {
      out.push({ role: 'user', content: blocks })
    }
  }

  for (const message of messages) {
    const type = message._getType()
    const text = contentToText(message.content)

    switch (type) {
      case 'system':
        systemParts.push(text)
        break
      case 'human':
        pushUserBlocks([{ type: 'text', text }])
        break
      case 'ai': {
        const raw = message.additional_kwargs[RAW_CONTENT_KEY] as
          | BetaContentBlockParam[]
          | undefined
        if (raw) {
          out.push({ role: 'assistant', content: raw })
          break
        }
        const blocks: BetaContentBlockParam[] = []
        if (text) blocks.push({ type: 'text', text })
        for (const call of (message as AIMessage).tool_calls ?? []) {
          blocks.push({
            type: 'tool_use',
            id: call.id ?? crypto.randomUUID(),
            name: call.name,
            input: call.args,
          })
        }
        if (blocks.length > 0) out.push({ role: 'assistant', content: blocks })
        break
      }
      case 'tool': {
        const toolCallId = (message as unknown as { tool_call_id: string }).tool_call_id
        pushUserBlocks([
          {
            type: 'tool_result',
            tool_use_id: toolCallId,
            content: text,
            ...(text.startsWith('Error:') && { is_error: true }),
          },
        ])
        break
      }
      default:
        throw new Error(`Unsupported message type for Anthropic: ${type}`)
    }
  }

  return { system: systemParts.length > 0 ? systemParts.join('\n\n') : undefined, messages: out }
}

/** Convert an API response into a LangChain AIMessage plus normalized tool calls. */
export function fromAnthropicResponse(response: BetaMessage): GenerationResult {
  const refused = response.stop_reason === 'refusal'
  const toolCalls: ToolCall[] = []
  const textParts: string[] = []

  for (const block of response.content) {
    if (block.type === 'text') textParts.push(block.text)
    if (block.type === 'tool_use' && !refused) {
      toolCalls.push({
        id: block.id,
        name: block.name,
        args: (block.input ?? {}) as Record<string, unknown>,
      })
    }
  }

  let content = textParts.join('')
  if (refused && !content) {
    content = `The model declined this request (category: ${response.stop_details?.category ?? 'unspecified'}).`
  }

  const message = new AIMessage({
    content,
    tool_calls: toolCalls.map((call) => ({
      id: call.id,
      name: call.name,
      args: call.args,
      type: 'tool_call' as const,
    })),
    additional_kwargs: { [RAW_CONTENT_KEY]: response.content },
  })

  return {
    message,
    toolCalls,
    usage: {
      promptTokens: response.usage.input_tokens,
      completionTokens: response.usage.output_tokens,
      totalTokens: response.usage.input_tokens + response.usage.output_tokens,
    },
  }
}

function contentToText(content: BaseMessage['content']): string {
  if (typeof content === 'string') return content
  return content
    .map((part) =>
      typeof part === 'object' && part !== null && 'text' in part ? String(part.text) : '',
    )
    .join('')
}

/**
 * Create an Anthropic provider with sensible defaults.
 */
export function createAnthropic(
  config: Partial<AnthropicConfig> = {},
  client?: AnthropicMessagesClient,
): AnthropicProvider {
  return new AnthropicProvider(
    { model: process.env['ANTHROPIC_MODEL'] ?? DEFAULT_ANTHROPIC_MODEL, ...config },
    client,
  )
}
