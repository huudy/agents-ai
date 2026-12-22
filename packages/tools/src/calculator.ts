import type { ToolRegistration } from '@agents/core'
import { z } from 'zod'
import type { CalculatorConfig, ToolResultWrapper } from './types.js'

/**
 * Calculator input schema
 */
export const CalculatorInputSchema = z.object({
  expression: z
    .string()
    .describe('Mathematical expression to evaluate (e.g., "2 + 2", "sqrt(16)", "sin(3.14)")'),
})

export type CalculatorInput = z.infer<typeof CalculatorInputSchema>

/**
 * Safe math expression evaluator
 * Only allows basic math operations and functions
 */
function evaluateExpression(expression: string, precision: number): number {
  // Define allowed functions and constants
  const mathContext: Record<string, number | ((...args: number[]) => number)> = {
    // Constants
    PI: Math.PI,
    E: Math.E,
    // Functions
    abs: Math.abs,
    ceil: Math.ceil,
    floor: Math.floor,
    round: Math.round,
    sqrt: Math.sqrt,
    cbrt: Math.cbrt,
    pow: Math.pow,
    exp: Math.exp,
    log: Math.log,
    log10: Math.log10,
    log2: Math.log2,
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    asin: Math.asin,
    acos: Math.acos,
    atan: Math.atan,
    atan2: Math.atan2,
    sinh: Math.sinh,
    cosh: Math.cosh,
    tanh: Math.tanh,
    min: Math.min,
    max: Math.max,
    random: Math.random,
    trunc: Math.trunc,
    sign: Math.sign,
  }

  // Sanitize expression - only allow safe characters
  const sanitized = expression
    .replace(/\s+/g, '') // Remove whitespace
    .replace(/\*\*/g, '^') // Convert ** to ^
    .replace(/\^/g, '**') // Convert ^ back to **

  // Check for invalid characters
  const validPattern = /^[0-9+\-*/%().a-zA-Z,\s]+$/
  if (!validPattern.test(sanitized)) {
    throw new Error('Expression contains invalid characters')
  }

  // Check for dangerous patterns
  const dangerousPatterns = [
    /\beval\b/i,
    /\bfunction\b/i,
    /\bnew\b/i,
    /\bthis\b/i,
    /\bwindow\b/i,
    /\bglobal\b/i,
    /\bprocess\b/i,
    /\brequire\b/i,
    /\bimport\b/i,
    /\bexport\b/i,
  ]

  for (const pattern of dangerousPatterns) {
    if (pattern.test(sanitized)) {
      throw new Error('Expression contains disallowed keywords')
    }
  }

  // Build evaluation context
  const contextKeys = Object.keys(mathContext)
  const contextValues = Object.values(mathContext)

  // Create function with math context
  const fn = new Function(...contextKeys, `"use strict"; return (${sanitized})`)
  const result = fn(...contextValues)

  if (typeof result !== 'number' || !Number.isFinite(result)) {
    throw new Error('Expression did not evaluate to a valid number')
  }

  // Apply precision
  return Number(result.toFixed(precision))
}

/**
 * Create a calculator tool
 */
export function createCalculatorTool(config: CalculatorConfig = {}): ToolRegistration {
  const { precision = 10, verbose = false } = config

  return {
    definition: {
      name: 'calculator',
      description:
        'Evaluates mathematical expressions. Supports basic arithmetic (+, -, *, /, %), powers (**), and functions like sqrt, sin, cos, tan, log, exp, abs, ceil, floor, round, min, max. Constants: PI, E.',
      parameters: {
        type: 'object',
        properties: {
          expression: {
            type: 'string',
            description: 'Mathematical expression to evaluate',
          },
        },
        required: ['expression'],
      },
    },
    execute: async (args: Record<string, unknown>): Promise<ToolResultWrapper<number>> => {
      try {
        const { expression } = CalculatorInputSchema.parse(args)

        if (verbose) {
          console.log(`[Calculator] Evaluating: ${expression}`)
        }

        const result = evaluateExpression(expression, precision)

        if (verbose) {
          console.log(`[Calculator] Result: ${result}`)
        }

        return {
          success: true,
          data: result,
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error'
        return {
          success: false,
          error: `Calculation failed: ${errorMessage}`,
        }
      }
    },
  }
}
