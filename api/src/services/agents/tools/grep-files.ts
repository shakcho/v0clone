/**
 * Grep Files Tool
 * 
 * Allows agents to search for patterns across project files.
 */

import { z } from 'zod';
import { logToolCall } from '../agent-logger';
import { type FileToolContext, type GrepMatch } from './types';

/** Input schema for grep_files tool */
export const grepFilesInputSchema = z.object({
  pattern: z.string().describe('The text or regex pattern to search for (e.g., "getUsersFromDatabase", "export function", "import.*from")'),
  filePattern: z.string().optional().describe('Optional glob pattern to filter files (e.g., "*.tsx", "components/*"). Leave empty to search all files.'),
});

export type GrepFilesInput = z.infer<typeof grepFilesInputSchema>;

export interface GrepFilesOutput {
  pattern: string;
  filePattern: string;
  matches: GrepMatch[];
  matchCount: number;
  message: string;
}

/** Configuration for grep behavior */
export interface GrepConfig {
  /** Maximum matches per file (default: 5) */
  maxMatchesPerFile?: number;
  /** Maximum total matches (default: 50) */
  maxTotalMatches?: number;
  /** Maximum content length per match (default: 200) */
  maxContentLength?: number;
}

const DEFAULT_CONFIG: Required<GrepConfig> = {
  maxMatchesPerFile: 5,
  maxTotalMatches: 50,
  maxContentLength: 200,
};

/**
 * Create a grep_files tool for the given context
 */
export function createGrepFilesTool(context: FileToolContext, config: GrepConfig = {}) {
  const { files, agentName } = context;
  const cfg = { ...DEFAULT_CONFIG, ...config };

  return {
    name: 'grep_files',
    description: 'Search for a pattern (text or regex) across all files in the project. Use this to find imports, function definitions, component usages, or any code patterns.',
    inputSchema: grepFilesInputSchema,
    execute: async ({ pattern, filePattern }: GrepFilesInput): Promise<GrepFilesOutput> => {
      const matches: GrepMatch[] = [];
      
      // Create regex from pattern
      let regex: RegExp;
      try {
        regex = new RegExp(pattern, 'gi');
      } catch {
        // If invalid regex, treat as literal string
        regex = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      }
      
      // Filter files by pattern if provided
      let filesToSearch = files;
      if (filePattern) {
        const normalizedPattern = filePattern.replace(/\*/g, '');
        filesToSearch = filesToSearch.filter(f => f.path.includes(normalizedPattern));
      }
      
      // Search through files
      for (const file of filesToSearch) {
        const lines = file.content.split('\n');
        let fileMatchCount = 0;
        
        for (let i = 0; i < lines.length; i++) {
          if (regex.test(lines[i])) {
            matches.push({
              file: file.path,
              line: i + 1,
              content: lines[i].trim().substring(0, cfg.maxContentLength),
            });
            fileMatchCount++;
            
            // Limit matches per file
            if (fileMatchCount >= cfg.maxMatchesPerFile) {
              break;
            }
          }
          regex.lastIndex = 0; // Reset regex state
        }
        
        // Limit total matches
        if (matches.length >= cfg.maxTotalMatches) {
          break;
        }
      }
      
      const result: GrepFilesOutput = {
        pattern,
        filePattern: filePattern || '*',
        matches,
        matchCount: matches.length,
        message: matches.length > 0 
          ? `Found ${matches.length} matches. Use these to understand the codebase patterns.`
          : `No matches found for "${pattern}". Try a different pattern.`,
      };
      
      logToolCall({
        agentName,
        toolName: 'grep_files',
        toolArgs: { pattern, filePattern },
        toolResult: { pattern, matchCount: matches.length, files: [...new Set(matches.map(m => m.file))] },
      });
      
      return result;
    },
  };
}

/**
 * Create a simplified grep_files tool (no filePattern option)
 * Used by intent agent for simpler code discovery
 */
export function createSimpleGrepFilesTool(context: FileToolContext, config: GrepConfig = {}) {
  const { files, agentName } = context;
  const cfg = { ...DEFAULT_CONFIG, maxTotalMatches: 30, ...config };

  const simpleInputSchema = z.object({
    pattern: z.string().describe('The text or regex pattern to search for (e.g., "getUsersFromDatabase", "function handleSubmit", "const sortBy")'),
  });

  return {
    name: 'grep_files',
    description: 'Search for a pattern (text or regex) across all files in the project. Use this to find where specific functions, methods, variables, or constants are defined.',
    inputSchema: simpleInputSchema,
    execute: async ({ pattern }: { pattern: string }): Promise<GrepFilesOutput> => {
      const matches: GrepMatch[] = [];
      
      // Create regex from pattern
      let regex: RegExp;
      try {
        regex = new RegExp(pattern, 'gi');
      } catch {
        regex = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      }
      
      // Search through files
      for (const file of files) {
        const lines = file.content.split('\n');
        let fileMatchCount = 0;
        
        for (let i = 0; i < lines.length; i++) {
          if (regex.test(lines[i])) {
            matches.push({
              file: file.path,
              line: i + 1,
              content: lines[i].trim().substring(0, cfg.maxContentLength),
            });
            fileMatchCount++;
            
            if (fileMatchCount >= cfg.maxMatchesPerFile) {
              break;
            }
          }
          regex.lastIndex = 0;
        }
        
        if (matches.length >= cfg.maxTotalMatches) {
          break;
        }
      }
      
      const result: GrepFilesOutput = {
        pattern,
        filePattern: '*',
        matches,
        matchCount: matches.length,
        message: matches.length > 0 
          ? `Found ${matches.length} matches. Use the file path from matches for fixScope.errorFile.`
          : `No matches found for "${pattern}".`,
      };
      
      logToolCall({
        agentName,
        toolName: 'grep_files',
        toolArgs: { pattern },
        toolResult: { pattern, matchCount: matches.length, files: [...new Set(matches.map(m => m.file))] },
      });
      
      return result;
    },
  };
}
