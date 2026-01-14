/**
 * Agent Tools Registry
 * 
 * Central registry for all agent tools.
 * Provides factory functions to create tool sets for different agents.
 */

import { zodSchema } from 'ai';
import { type FileToolContext } from './types';
import { createReadFileTool } from './read-file';
import { createListFilesTool } from './list-files';
import { createGrepFilesTool, createSimpleGrepFilesTool } from './grep-files';

// Re-export types
export * from './types';
export { createReadFileTool } from './read-file';
export { createListFilesTool } from './list-files';
export { createGrepFilesTool, createSimpleGrepFilesTool } from './grep-files';

/**
 * Tool set for file generation agent
 * Includes: read_file, list_files, grep_files
 */
export function createFileGenerationTools(context: FileToolContext) {
  const readFile = createReadFileTool(context);
  const listFiles = createListFilesTool(context);
  const grepFiles = createGrepFilesTool(context);

  return {
    read_file: {
      description: readFile.description,
      inputSchema: zodSchema(readFile.inputSchema),
      execute: readFile.execute,
    },
    list_files: {
      description: listFiles.description,
      inputSchema: zodSchema(listFiles.inputSchema),
      execute: listFiles.execute,
    },
    grep_files: {
      description: grepFiles.description,
      inputSchema: zodSchema(grepFiles.inputSchema),
      execute: grepFiles.execute,
    },
  };
}

/**
 * Tool set for intent classification agent
 * Includes: grep_files (simplified version for code discovery)
 */
export function createIntentAgentTools(context: FileToolContext) {
  const grepFiles = createSimpleGrepFilesTool(context);

  return {
    grep_files: {
      description: grepFiles.description,
      inputSchema: zodSchema(grepFiles.inputSchema),
      execute: grepFiles.execute,
    },
  };
}

/**
 * System prompt additions for file generation tools
 */
export const FILE_GENERATION_TOOLS_PROMPT = `
## TOOL-ASSISTED GENERATION MODE
You have tools to explore the project:
- read_file: Read any file
- list_files: List files in a directory
- grep_files: Search for patterns across files

WORKFLOW:
1. Use tools if needed to understand the codebase
2. After tool use, output ONLY the complete file code

⚠️ CRITICAL: Your FINAL output must be PURE CODE ONLY.
- NO "I'll help you..." or "Here's the code..."
- NO explanations before or after the code
- Start with 'use client', import, or // comment
- The response is written directly to a file`;

/**
 * System prompt additions for intent agent tools
 */
export const INTENT_AGENT_TOOLS_PROMPT = `
## CODE SEARCH TOOLS
You have access to the grep_files tool to search for code identifiers in the existing codebase.

**WHEN TO USE grep_files:**
- User mentions a specific function/method name (e.g., "getUsersFromDatabase", "handleSubmit")
- User mentions a variable or constant (e.g., "sortBy default value", "the API_URL")
- User describes a bug in specific code without mentioning the file

**HOW TO USE:**
1. Extract the identifier from the user message
2. Call grep_files with that pattern
3. Use the file path from results to set errorFile in fixScope

**IMPORTANT:**
- ALWAYS search before guessing file paths
- After using tools, respond with the JSON classification
- The grep_files results tell you the EXACT file to include in fixScope.errorFile`;
