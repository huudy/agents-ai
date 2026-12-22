// Types
export type {
  BaseToolConfig,
  WebSearchConfig,
  HttpFetchConfig,
  FileConfig,
  CalculatorConfig,
  ToolResultWrapper,
} from './types.js'

// Calculator
export {
  createCalculatorTool,
  CalculatorInputSchema,
} from './calculator.js'
export type { CalculatorInput } from './calculator.js'

// Web Search
export {
  createWebSearchTool,
  WebSearchInputSchema,
} from './web-search.js'
export type { WebSearchInput, SearchResult } from './web-search.js'

// HTTP Fetch
export {
  createHttpFetchTool,
  HttpFetchInputSchema,
} from './http-fetch.js'
export type { HttpFetchInput, HttpResponse } from './http-fetch.js'

// File Operations
export {
  createReadFileTool,
  createWriteFileTool,
  createListDirTool,
  ReadFileInputSchema,
  WriteFileInputSchema,
  ListDirInputSchema,
} from './file-ops.js'
export type { FileInfo } from './file-ops.js'

// Convenience function to create all tools
import type { ToolRegistration } from '@agents/core'
import { createCalculatorTool } from './calculator.js'
import { createListDirTool, createReadFileTool, createWriteFileTool } from './file-ops.js'
import { createHttpFetchTool } from './http-fetch.js'
import type { FileConfig, HttpFetchConfig, WebSearchConfig } from './types.js'
import { createWebSearchTool } from './web-search.js'

export interface CreateAllToolsConfig {
  calculator?: boolean
  webSearch?: WebSearchConfig | boolean
  httpFetch?: HttpFetchConfig | boolean
  fileOps?: FileConfig | boolean
  verbose?: boolean | undefined
}

/**
 * Create a set of common tools
 */
export function createTools(config: CreateAllToolsConfig = {}): ToolRegistration[] {
  const tools: ToolRegistration[] = []
  const verbose = config.verbose ?? false

  if (config.calculator !== false) {
    tools.push(createCalculatorTool({ verbose }))
  }

  if (config.webSearch) {
    const searchConfig = typeof config.webSearch === 'object' ? config.webSearch : {}
    tools.push(createWebSearchTool({ ...searchConfig, verbose }))
  }

  if (config.httpFetch !== false) {
    const fetchConfig = typeof config.httpFetch === 'object' ? config.httpFetch : {}
    tools.push(createHttpFetchTool({ ...fetchConfig, verbose }))
  }

  if (config.fileOps !== false) {
    const fileConfig = typeof config.fileOps === 'object' ? config.fileOps : {}
    tools.push(createReadFileTool({ ...fileConfig, verbose }))
    tools.push(createWriteFileTool({ ...fileConfig, verbose }))
    tools.push(createListDirTool({ ...fileConfig, verbose }))
  }

  return tools
}
