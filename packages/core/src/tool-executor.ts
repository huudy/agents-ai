import type { ToolCall, ToolDefinition, ToolExecutor, ToolResult } from './types.js'

/**
 * Function signature for tool implementations
 */
export type ToolFunction = (args: Record<string, unknown>) => Promise<unknown>

/**
 * Tool registration with definition and implementation
 */
export interface ToolRegistration {
  definition: ToolDefinition
  execute: ToolFunction
}

/**
 * Simple tool executor that manages tool registration and execution
 */
export class SimpleToolExecutor implements ToolExecutor {
  private tools: Map<string, ToolRegistration> = new Map()

  /**
   * Register a tool
   */
  register(registration: ToolRegistration): this {
    this.tools.set(registration.definition.name, registration)
    return this
  }

  /**
   * Register multiple tools
   */
  registerAll(registrations: ToolRegistration[]): this {
    for (const reg of registrations) {
      this.register(reg)
    }
    return this
  }

  /**
   * Execute a tool call
   */
  async execute(call: ToolCall): Promise<ToolResult> {
    const tool = this.tools.get(call.name)

    if (!tool) {
      return {
        toolCallId: call.id,
        name: call.name,
        result: null,
        error: `Tool not found: ${call.name}`,
      }
    }

    try {
      const result = await tool.execute(call.args)
      return {
        toolCallId: call.id,
        name: call.name,
        result,
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error'
      return {
        toolCallId: call.id,
        name: call.name,
        result: null,
        error: errorMessage,
      }
    }
  }

  /**
   * Check if a tool exists
   */
  has(name: string): boolean {
    return this.tools.has(name)
  }

  /**
   * List all registered tools
   */
  list(): ToolDefinition[] {
    return Array.from(this.tools.values()).map((t) => t.definition)
  }

  /**
   * Get a tool by name
   */
  get(name: string): ToolRegistration | undefined {
    return this.tools.get(name)
  }

  /**
   * Remove a tool
   */
  remove(name: string): boolean {
    return this.tools.delete(name)
  }

  /**
   * Clear all tools
   */
  clear(): void {
    this.tools.clear()
  }
}

/**
 * Create a tool executor with initial tools
 */
export function createToolExecutor(tools: ToolRegistration[] = []): SimpleToolExecutor {
  const executor = new SimpleToolExecutor()
  executor.registerAll(tools)
  return executor
}
