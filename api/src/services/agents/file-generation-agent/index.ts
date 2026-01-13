/**
 * File Generation Agent
 * 
 * Generates individual code files based on the planning agent's output.
 * Uses a faster model for quick file generation.
 */

// Main exports
export { generateFile } from './single-file-generator';
export { generateFiles } from './batch-generator';
export { getFileType } from './file-type-detector';

// Types
export type { 
  FileGenerationOptions, 
  FilesGenerationOptions,
  TruncatedFileInfo,
} from './types';
