import { z } from 'zod'
import { readFile, writeFile, readdir, stat, mkdir } from 'node:fs/promises'
import { join, resolve, extname, dirname } from 'node:path'
import type { ToolRegistration } from '@agents/core'
import type { FileConfig, ToolResultWrapper } from './types.js'

/**
 * Read file input schema
 */
export const ReadFileInputSchema = z.object({
  path: z.string().describe('File path to read'),
  encoding: z.enum(['utf-8', 'base64']).optional().default('utf-8').describe('File encoding'),
})

/**
 * Write file input schema
 */
export const WriteFileInputSchema = z.object({
  path: z.string().describe('File path to write'),
  content: z.string().describe('Content to write'),
  createDirs: z.boolean().optional().default(true).describe('Create parent directories if needed'),
})

/**
 * List directory input schema
 */
export const ListDirInputSchema = z.object({
  path: z.string().describe('Directory path to list'),
  recursive: z.boolean().optional().default(false).describe('List recursively'),
})

/**
 * File info type
 */
export interface FileInfo {
  name: string
  path: string
  isDirectory: boolean
  size: number
  modified: string
}

/**
 * Validate and resolve file path
 */
function resolvePath(basePath: string, filePath: string): string {
  const resolved = resolve(basePath, filePath)

  // Security check: ensure resolved path is within base directory
  if (!resolved.startsWith(resolve(basePath))) {
    throw new Error('Path traversal attempt detected')
  }

  return resolved
}

/**
 * Check file extension against allowed list
 */
function checkExtension(filePath: string, allowed: string[] | undefined): void {
  if (!allowed || allowed.length === 0) return

  const ext = extname(filePath).toLowerCase()
  if (ext && !allowed.includes(ext)) {
    throw new Error(`File extension not allowed: ${ext}`)
  }
}

/**
 * Create a read file tool
 */
export function createReadFileTool(config: FileConfig = {}): ToolRegistration {
  const {
    baseDir = process.cwd(),
    allowedExtensions,
    maxFileSize = 10 * 1024 * 1024, // 10MB default
    verbose = false,
  } = config

  return {
    definition: {
      name: 'read_file',
      description: 'Reads the contents of a file. Returns the file content as text.',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Path to the file to read',
          },
          encoding: {
            type: 'string',
            enum: ['utf-8', 'base64'],
            description: 'File encoding (default: utf-8)',
          },
        },
        required: ['path'],
      },
    },
    execute: async (args: Record<string, unknown>): Promise<ToolResultWrapper<string>> => {
      try {
        const { path, encoding } = ReadFileInputSchema.parse(args)
        const resolvedPath = resolvePath(baseDir, path)

        checkExtension(resolvedPath, allowedExtensions)

        // Check file size
        const stats = await stat(resolvedPath)
        if (stats.size > maxFileSize) {
          throw new Error(`File too large: ${stats.size} bytes (max: ${maxFileSize})`)
        }

        if (verbose) {
          console.log(`[ReadFile] Reading: ${resolvedPath}`)
        }

        const content = await readFile(resolvedPath, encoding === 'base64' ? 'base64' : 'utf-8')

        return {
          success: true,
          data: content,
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error'
        return {
          success: false,
          error: `Failed to read file: ${errorMessage}`,
        }
      }
    },
  }
}

/**
 * Create a write file tool
 */
export function createWriteFileTool(config: FileConfig = {}): ToolRegistration {
  const {
    baseDir = process.cwd(),
    allowedExtensions,
    maxFileSize = 10 * 1024 * 1024,
    verbose = false,
  } = config

  return {
    definition: {
      name: 'write_file',
      description: 'Writes content to a file. Creates the file if it does not exist.',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Path to the file to write',
          },
          content: {
            type: 'string',
            description: 'Content to write to the file',
          },
          createDirs: {
            type: 'boolean',
            description: 'Create parent directories if needed (default: true)',
          },
        },
        required: ['path', 'content'],
      },
    },
    execute: async (args: Record<string, unknown>): Promise<ToolResultWrapper<string>> => {
      try {
        const { path, content, createDirs } = WriteFileInputSchema.parse(args)
        const resolvedPath = resolvePath(baseDir, path)

        checkExtension(resolvedPath, allowedExtensions)

        // Check content size
        if (content.length > maxFileSize) {
          throw new Error(`Content too large: ${content.length} bytes (max: ${maxFileSize})`)
        }

        // Create directories if needed
        if (createDirs) {
          await mkdir(dirname(resolvedPath), { recursive: true })
        }

        if (verbose) {
          console.log(`[WriteFile] Writing: ${resolvedPath}`)
        }

        await writeFile(resolvedPath, content, 'utf-8')

        return {
          success: true,
          data: `File written successfully: ${resolvedPath}`,
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error'
        return {
          success: false,
          error: `Failed to write file: ${errorMessage}`,
        }
      }
    },
  }
}

/**
 * Create a list directory tool
 */
export function createListDirTool(config: FileConfig = {}): ToolRegistration {
  const { baseDir = process.cwd(), verbose = false } = config

  async function listRecursive(dirPath: string): Promise<FileInfo[]> {
    const entries = await readdir(dirPath, { withFileTypes: true })
    const results: FileInfo[] = []

    for (const entry of entries) {
      const fullPath = join(dirPath, entry.name)
      const stats = await stat(fullPath)

      results.push({
        name: entry.name,
        path: fullPath,
        isDirectory: entry.isDirectory(),
        size: stats.size,
        modified: stats.mtime.toISOString(),
      })

      if (entry.isDirectory()) {
        const subEntries = await listRecursive(fullPath)
        results.push(...subEntries)
      }
    }

    return results
  }

  return {
    definition: {
      name: 'list_directory',
      description: 'Lists files and directories in a given path.',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Directory path to list',
          },
          recursive: {
            type: 'boolean',
            description: 'List contents recursively (default: false)',
          },
        },
        required: ['path'],
      },
    },
    execute: async (
      args: Record<string, unknown>
    ): Promise<ToolResultWrapper<FileInfo[]>> => {
      try {
        const { path, recursive } = ListDirInputSchema.parse(args)
        const resolvedPath = resolvePath(baseDir, path)

        if (verbose) {
          console.log(`[ListDir] Listing: ${resolvedPath} (recursive: ${recursive})`)
        }

        let results: FileInfo[]

        if (recursive) {
          results = await listRecursive(resolvedPath)
        } else {
          const entries = await readdir(resolvedPath, { withFileTypes: true })
          results = await Promise.all(
            entries.map(async (entry) => {
              const fullPath = join(resolvedPath, entry.name)
              const stats = await stat(fullPath)
              return {
                name: entry.name,
                path: fullPath,
                isDirectory: entry.isDirectory(),
                size: stats.size,
                modified: stats.mtime.toISOString(),
              }
            })
          )
        }

        return {
          success: true,
          data: results,
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error'
        return {
          success: false,
          error: `Failed to list directory: ${errorMessage}`,
        }
      }
    },
  }
}
