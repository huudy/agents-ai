import { describe, expect, test } from 'bun:test'
import type Anthropic from '@anthropic-ai/sdk'
import { AIMessage, HumanMessage, SystemMessage, ToolMessage } from '@langchain/core/messages'
import { type AnthropicMessagesClient, createAnthropic, toAnthropicMessages } from './anthropic.js'

type Params = Anthropic.Beta.MessageCreateParamsNonStreaming

function fakeClient(response: Partial<Anthropic.Beta.BetaMessage>) {
  const requests: Params[] = []
  const client: AnthropicMessagesClient = {
    beta: {
      messages: {
        create: async (params) => {
          requests.push(params)
          return {
            id: 'msg_1',
            type: 'message',
            role: 'assistant',
            model: params.model,
            content: [],
            stop_reason: 'end_turn',
            stop_details: null,
            usage: { input_tokens: 10, output_tokens: 5 },
            ...response,
          } as Anthropic.Beta.BetaMessage
        },
      },
    },
  }
  return { client, requests }
}

describe('toAnthropicMessages', () => {
  test('hoists system messages and merges consecutive tool results into one user turn', () => {
    const { system, messages } = toAnthropicMessages([
      new SystemMessage('Be precise.'),
      new HumanMessage('Compute two things'),
      new AIMessage({
        content: '',
        tool_calls: [
          { id: 't1', name: 'calc', args: { e: '1+1' }, type: 'tool_call' },
          { id: 't2', name: 'calc', args: { e: '2+2' }, type: 'tool_call' },
        ],
      }),
      new ToolMessage({ tool_call_id: 't1', content: '2' }),
      new ToolMessage({ tool_call_id: 't2', content: 'Error: boom' }),
    ])

    expect(system).toBe('Be precise.')
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user'])
    const toolTurn = messages[2]?.content as Anthropic.Beta.BetaContentBlockParam[]
    expect(toolTurn).toHaveLength(2)
    expect(toolTurn[1]).toMatchObject({ type: 'tool_result', tool_use_id: 't2', is_error: true })
  })

  test('replays raw assistant content (thinking + tool_use) unchanged', () => {
    const raw = [
      { type: 'thinking', thinking: '', signature: 'sig' },
      { type: 'tool_use', id: 't1', name: 'calc', input: {} },
    ]
    const { messages } = toAnthropicMessages([
      new HumanMessage('Hi'),
      new AIMessage({ content: '', additional_kwargs: { anthropicContent: raw } }),
    ])
    expect(messages[1]?.content).toEqual(raw as Anthropic.Beta.BetaContentBlockParam[])
  })
})

describe('AnthropicProvider', () => {
  test('sends no sampling params, maps tools and enables refusal fallback', async () => {
    const { client, requests } = fakeClient({
      content: [
        { type: 'text', text: 'Let me check.', citations: null },
        {
          type: 'tool_use',
          id: 'tu_1',
          name: 'calc',
          input: { e: '1+1' },
          caller: { type: 'direct' },
        },
      ] as Anthropic.Beta.BetaContentBlock[],
      stop_reason: 'tool_use',
    })
    const provider = createAnthropic({ model: 'claude-opus-5-5' }, client)

    const result = await provider.generateWithTools(
      [new SystemMessage('sys'), new HumanMessage('1+1?')],
      [{ name: 'calc', description: 'math', parameters: { type: 'object', properties: {} } }],
    )

    const request = requests[0] as Params & Record<string, unknown>
    expect(request.model).toBe('claude-opus-5-5')
    expect(request.system).toBe('sys')
    expect(request).not.toHaveProperty('temperature')
    expect(request).not.toHaveProperty('top_k')
    expect(request).not.toHaveProperty('top_p')
    expect(request.tools?.[0]).toMatchObject({ name: 'calc', description: 'math' })
    expect(request['fallbacks']).toBe('default')
    expect(request.betas).toContain('server-side-fallback-2026-07-01')

    expect(result.toolCalls).toEqual([{ id: 'tu_1', name: 'calc', args: { e: '1+1' } }])
    expect(result.usage?.totalTokens).toBe(15)
  })

  test('turns a refusal into a final answer with no tool calls', async () => {
    const { client } = fakeClient({
      content: [],
      stop_reason: 'refusal',
      stop_details: {
        category: 'cyber',
        explanation: null,
      } as Anthropic.Beta.BetaRefusalStopDetails,
    })
    const provider = createAnthropic({ model: 'claude-opus-5-5', fallbacks: false }, client)

    const result = await provider.generateWithTools([new HumanMessage('x')], [])
    expect(result.toolCalls).toHaveLength(0)
    expect(String(result.message.content)).toContain('category: cyber')
  })
})
