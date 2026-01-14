/**
 * List Files Tool
 * 
 * Allows agents to list files in the project.
 */

import { z } from 'zod';
import { logToolCall } from '../agent-logger';
import { type FileToolContext } from './types';

/** Input schema for list_files tool */
export const listFilesInputSchema = z.object({
  directory: z.string().optional().describe('Optional directory to filter (e.g., "components", "lib"). Leave empty to list all files.'),
});

export type ListFilesInput = z.infer<typeof listFilesInputSchema>;

export interface ListFilesOutput {
  directory: string;
  files: string[];
  count: number;
  message: string;
}

/**
 * Create a list_files tool for the given context
 */
export function createListFilesTool(context: FileToolContext) {
  const { files, agentName } = context;

  return {
    name: 'list_files',
    description: 'List all files in the project to understand the project structure and find import paths',
    inputSchema: listFilesInputSchema,
    execute: async ({ directory }: ListFilesInput): Promise<ListFilesOutput> => {
      let filePaths = files.map(f => f.path);
      
      if (directory) {
        const normalizedDir = directory.replace(/^\/|\/$/g, '');
        filePaths = filePaths.filter(f => f.includes(normalizedDir));
      }
      
      const result: ListFilesOutput = {
        directory: directory || '/',
        files: filePaths,
        count: filePaths.length,
        message: `Found ${filePaths.length} files. Use these exact paths for imports.`,
      };
      
      logToolCall({
        agentName,
        toolName: 'list_files',
        toolArgs: { directory },
        toolResult: result,
      });
      
      return result;
    },
  };
}
