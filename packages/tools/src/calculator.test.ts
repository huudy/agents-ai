import { describe, expect, test } from 'bun:test'
import { createCalculatorTool } from './calculator.js'
import type { ToolResultWrapper } from './types.js'

const calc = createCalculatorTool()
const run = async (expression: string) =>
  (await calc.execute({ expression })) as ToolResultWrapper<number>

describe('calculator tool', () => {
  test.each([
    ['2 + 2 * 3', 8],
    ['sqrt(16) + 2 ** 3', 12],
    ['max(1, 5, 3)', 5],
    ['round(PI * 100) / 100', 3.14],
  ])('evaluates %s', async (expression, expected) => {
    const result = await run(expression)
    expect(result.success).toBe(true)
    expect(result.data).toBeCloseTo(expected)
  })

  test.each([
    'process.exit(1)',
    'constructor.constructor("return process")()',
    'globalThis',
    'function() { return 1 }',
  ])('rejects unsafe input: %s', async (expression) => {
    const result = await run(expression)
    expect(result.success).toBe(false)
  })

  test('rejects missing expression', async () => {
    const result = (await calc.execute({})) as ToolResultWrapper<number>
    expect(result.success).toBe(false)
  })
})
