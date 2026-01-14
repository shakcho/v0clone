/**
 * Read File Tool
 * 
 * Allows agents to read file contents from the project.
 */

import { z } from 'zod';
import { logToolCall } from '../agent-logger';
import { type FileToolContext, normalizePath } from './types';

/** Input schema for read_file tool */
export const readFileInputSchema = z.object({
  path: z.string().describe('The file path to read (e.g., "components/MyComponent.tsx" or "lib/utils.ts")'),
});

export type ReadFileInput = z.infer<typeof readFileInputSchema>;

export interface ReadFileOutput {
  path: string;
  content?: string;
  error?: string;
  message?: string;
}

/**
 * Create a read_file tool for the given context
 */
export function createReadFileTool(context: FileToolContext) {
  const { files, currentFilePath, currentFileContent, agentName } = context;

  return {
    name: 'read_file',
    description: 'Read any file in the project to understand its content, imports, or patterns',
    inputSchema: readFileInputSchema,
    execute: async ({ path }: ReadFileInput): Promise<ReadFileOutput> => {
      const normalizedRequestPath = normalizePath(path);
      
      // First check if it's the current file being updated
      if (currentFilePath && normalizedRequestPath === normalizePath(currentFilePath) && currentFileContent) {
        const result: ReadFileOutput = {
          path,
          content: currentFileContent,
          message: 'Current file content retrieved. Generate the updated content.',
        };
        logToolCall({
          agentName,
          toolName: 'read_file',
          toolArgs: { path },
          toolResult: { path, contentLength: currentFileContent.length, message: result.message },
        });
        return result;
      }
      
      // Search in all existing files
      const matchingFile = files.find(f => 
        normalizePath(f.path) === normalizedRequestPath
      );
      
      if (matchingFile) {
        const result: ReadFileOutput = {
          path: matchingFile.path,
          content: matchingFile.content,
          message: 'File content retrieved successfully.',
        };
        logToolCall({
          agentName,
          toolName: 'read_file',
          toolArgs: { path },
          toolResult: { path: matchingFile.path, contentLength: matchingFile.content.length, message: result.message },
        });
        return result;
      }
      
      const result: ReadFileOutput = {
        path,
        error: `File not found. Available files: ${files.map(f => f.path).slice(0, 10).join(', ') || 'none'}${files.length > 10 ? '...' : ''}`,
      };
      logToolCall({
        agentName,
        toolName: 'read_file',
        toolArgs: { path },
        error: result.error,
      });
      return result;
    },
  };
}
