import { z } from 'zod'

/**
 * Base tool configuration
 */
export interface BaseToolConfig {
  /** Enable verbose logging */
  verbose?: boolean | undefined
}

/**
 * Web search configuration
 */
export interface WebSearchConfig extends BaseToolConfig {
  /** Search API key */
  apiKey?: string
  /** Search engine to use */
  engine?: 'tavily' | 'serper' | 'brave'
  /** Maximum number of results */
  maxResults?: number
}

/**
 * HTTP fetch configuration
 */
export interface HttpFetchConfig extends BaseToolConfig {
  /** Default timeout in milliseconds */
  timeout?: number
  /** Default headers to include */
  headers?: Record<string, string>
  /** User agent string */
  userAgent?: string
}

/**
 * File operation configuration
 */
export interface FileConfig extends BaseToolConfig {
  /** Base directory for file operations */
  baseDir?: string
  /** Allowed file extensions */
  allowedExtensions?: string[]
  /** Maximum file size in bytes */
  maxFileSize?: number
}

/**
 * Calculator configuration
 */
export interface CalculatorConfig extends BaseToolConfig {
  /** Precision for decimal calculations */
  precision?: number
}

/**
 * Common tool result wrapper
 */
export interface ToolResultWrapper<T> {
  success: boolean
  data?: T
  error?: string
}
