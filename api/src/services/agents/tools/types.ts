/**
 * Agent Tools Types
 * 
 * Shared types for all agent tools.
 */

import { z } from 'zod';

/**
 * Context for tools that operate on project files
 */
export interface FileToolContext {
  /** All existing files in the project */
  files: Array<{ path: string; content: string }>;
  /** Current file being worked on (for update operations) */
  currentFilePath?: string;
  /** Content of current file (for update operations) */
  currentFileContent?: string;
  /** Agent name for logging */
  agentName: string;
}

/**
 * Result of a grep match
 */
export interface GrepMatch {
  file: string;
  line: number;
  content: string;
}

/**
 * Tool definition compatible with Vercel AI SDK
 */
export interface ToolDefinition<TInput = unknown, TOutput = unknown> {
  /** Tool name/identifier */
  name: string;
  /** Human-readable description */
  description: string;
  /** Zod schema for input validation */
  inputSchema: z.ZodType<TInput>;
  /** Execute function */
  execute: (input: TInput) => Promise<TOutput>;
}

/**
 * Tool factory function type
 */
export type ToolFactory<TInput = unknown, TOutput = unknown> = (
  context: FileToolContext
) => ToolDefinition<TInput, TOutput>;

/**
 * Normalize a file path for comparison
 */
export function normalizePath(filePath: string): string {
  return filePath
    .replace(/^\.\//, '')     // Remove leading ./
    .replace(/^\//, '')       // Remove leading /
    .replace(/\\/g, '/')      // Normalize backslashes
    .replace(/\/+/g, '/');    // Remove duplicate slashes
}
