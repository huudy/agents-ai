import { describe, expect, test } from 'bun:test'
import { AIMessage, type BaseMessage } from '@langchain/core/messages'
import { Agent } from './agent.js'
import { createToolExecutor } from './tool-executor.js'
import type { LLMProvider, ToolCall, ToolDefinition } from './types.js'

const echoTool = {
  definition: {
    name: 'echo',
    description: 'Echo the input',
    parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  },
  execute: async (args: Record<string, unknown>) => ({ echoed: args['text'] }),
}

type Step = { text: string; toolCalls?: ToolCall[] } | Error

/** Scripted provider: returns one step per call and records what it was sent. */
function scriptedProvider(steps: Step[]) {
  const calls: { messages: BaseMessage[]; tools: ToolDefinition[] }[] = []
  const provider: LLMProvider = {
    generate: async () => new AIMessage(''),
    stream: async function* () {},
    generateWithTools: async (messages, tools) => {
      calls.push({ messages: [...messages], tools })
      const step = steps[calls.length - 1]
      if (!step) throw new Error('No scripted step left')
      if (step instanceof Error) throw step
      const toolCalls = step.toolCalls ?? []
      return {
        message: new AIMessage({
          content: step.text,
          tool_calls: toolCalls.map((c) => ({ ...c, type: 'tool_call' as const })),
        }),
        toolCalls,
      }
    },
  }
  return { provider, calls }
}

function makeAgent(provider: LLMProvider, maxIterations = 5) {
  const tools = createToolExecutor([echoTool])
  return new Agent(
    { name: 'test', systemPrompt: 'You are a test agent.', tools: tools.list(), maxIterations },
    provider,
    tools,
  )
}

describe('Agent.run', () => {
  test('returns the final answer when no tools are needed', async () => {
    const { provider } = scriptedProvider([{ text: 'Hello!' }])
    const result = await makeAgent(provider).run({ input: 'Hi' })

    expect(result.success).toBe(true)
    expect(result.answer).toBe('Hello!')
    expect(result.iterations).toBe(1)
    expect(result.toolCalls).toHaveLength(0)
  })

  test('executes tool calls, reports them via callbacks and finishes', async () => {
    const { provider, calls } = scriptedProvider([
      { text: '', toolCalls: [{ id: 'call_1', name: 'echo', args: { text: 'ping' } }] },
      { text: 'The tool said ping.' },
    ])
    const seenCalls: ToolCall[] = []
    const seenResults: unknown[] = []

    const result = await makeAgent(provider).run({
      input: 'Use the tool',
      onToolCall: (call) => seenCalls.push(call),
      onToolResult: (r) => seenResults.push(r.result),
    })

    expect(result.success).toBe(true)
    expect(result.answer).toBe('The tool said ping.')
    expect(result.iterations).toBe(2)
    expect(result.toolCalls.map((c) => c.id)).toEqual(['call_1'])
    expect(result.toolResults[0]?.result).toEqual({ echoed: 'ping' })
    expect(seenCalls).toHaveLength(1)
    expect(seenResults).toEqual([{ echoed: 'ping' }])

    // Second LLM call must see the tool result in its history.
    const secondCallTypes = calls[1]?.messages.map((m) => m._getType())
    expect(secondCallTypes).toEqual(['system', 'human', 'ai', 'tool'])
  })

  test('sends exactly one system message and passes tools natively', async () => {
    const { provider, calls } = scriptedProvider([{ text: 'ok' }])
    await makeAgent(provider).run({ input: 'Hi' })

    const systemMessages = calls[0]?.messages.filter((m) => m._getType() === 'system')
    expect(systemMessages).toHaveLength(1)
    expect(calls[0]?.tools.map((t) => t.name)).toEqual(['echo'])
  })

  test('reports a tool error to the model instead of crashing', async () => {
    const { provider, calls } = scriptedProvider([
      { text: '', toolCalls: [{ id: 'call_1', name: 'missing_tool', args: {} }] },
      { text: 'Recovered.' },
    ])
    const result = await makeAgent(provider).run({ input: 'Go' })

    expect(result.success).toBe(true)
    expect(result.toolResults[0]?.error).toBe('Tool not found: missing_tool')
    const toolMessage = calls[1]?.messages.at(-1)
    expect(String(toolMessage?.content)).toContain('Error: Tool not found')
  })

  test('stops at the iteration limit', async () => {
    const loop = { text: '', toolCalls: [{ id: 'c', name: 'echo', args: { text: 'again' } }] }
    const { provider } = scriptedProvider([loop, loop, loop])
    const result = await makeAgent(provider, 2).run({ input: 'Loop forever' })

    expect(result.success).toBe(false)
    expect(result.error).toBe('Max iterations reached')
  })

  test('surfaces provider failures as an unsuccessful result', async () => {
    const { provider } = scriptedProvider([new Error('API down')])
    const result = await makeAgent(provider).run({ input: 'Hi' })

    expect(result.success).toBe(false)
    expect(result.error).toBe('API down')
  })
})
