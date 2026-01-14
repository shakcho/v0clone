/**
 * File Generation Agent Types
 */

import type { 
  AgentContext, 
  AgentEventCallback,
  FilePlan,
  FileGenerationResult,
  GeneratedFile,
} from '../types';

/**
 * Options for generating a single file
 */
export interface FileGenerationOptions {
  context: AgentContext;
  filePlan: FilePlan;
  generatedFiles: GeneratedFile[];
  allPlannedFiles: FilePlan[];
  onEvent?: AgentEventCallback;
  /** Data source schema information to include in the prompt */
  dataSourcePrompt?: string;
}

/**
 * Options for generating multiple files
 */
export interface FilesGenerationOptions {
  context: AgentContext;
  filePlans: FilePlan[];
  onEvent?: AgentEventCallback;
  onFileGenerated?: (file: GeneratedFile, allFiles: GeneratedFile[]) => Promise<void>;
  existingGeneratedFiles?: GeneratedFile[];
  /** Data source schema information to include in the prompt */
  dataSourcePrompt?: string;
}

/**
 * Truncated file info for context
 */
export interface TruncatedFileInfo {
  path: string;
  content: string;
}

/**
 * Re-export types
 */
export type { 
  AgentContext, 
  AgentEventCallback,
  FilePlan,
  FileGenerationResult,
  GeneratedFile,
};
