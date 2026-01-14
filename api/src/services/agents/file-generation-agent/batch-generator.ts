/**
 * Batch File Generator
 * 
 * Generates multiple files based on the plan.
 */

import type { FilePlan, GeneratedFile } from '../types';
import type { FilesGenerationOptions } from './types';
import { emit, logBatch } from './event-emitter';
import { generateFile } from './single-file-generator';
import { getFileType } from './file-type-detector';

/**
 * Generate multiple files based on the plan
 */
export async function generateFiles(
  context: FilesGenerationOptions['context'],
  filePlans: FilePlan[],
  onEvent?: FilesGenerationOptions['onEvent'],
  onFileGenerated?: FilesGenerationOptions['onFileGenerated'],
  existingGeneratedFiles?: GeneratedFile[],
  dataSourcePrompt?: string
): Promise<GeneratedFile[]> {
  emit(onEvent, { type: 'agent_start', agent: 'CodeGenerationAgent' });
  
  const generatedFiles = initializeGeneratedFiles(existingGeneratedFiles);
  const sortedFiles = sortByDependencies(filePlans);
  
  await generateAllFiles(
    context,
    sortedFiles,
    generatedFiles,
    filePlans,
    onEvent,
    onFileGenerated,
    dataSourcePrompt
  );
  
  emit(onEvent, { type: 'agent_complete', agent: 'CodeGenerationAgent', data: { filesGenerated: generatedFiles.length } });
  
  return generatedFiles;
}

/**
 * Initialize with any previously generated files (for resume)
 */
function initializeGeneratedFiles(existingFiles?: GeneratedFile[]): GeneratedFile[] {
  const files = existingFiles || [];
  
  if (files.length > 0) {
    logBatch(`Resuming with ${files.length} previously generated files`);
  }
  
  return files;
}

/**
 * Sort files by dependencies (files with no deps first)
 */
function sortByDependencies(filePlans: FilePlan[]): FilePlan[] {
  return [...filePlans].sort((a, b) => {
    const aDeps = a.dependencies?.length || 0;
    const bDeps = b.dependencies?.length || 0;
    return aDeps - bDeps;
  });
}

/**
 * Generate all files in sequence
 */
async function generateAllFiles(
  context: FilesGenerationOptions['context'],
  sortedFiles: FilePlan[],
  generatedFiles: GeneratedFile[],
  allPlannedFiles: FilePlan[],
  onEvent: FilesGenerationOptions['onEvent'],
  onFileGenerated: FilesGenerationOptions['onFileGenerated'],
  dataSourcePrompt?: string
): Promise<void> {
  const alreadyGeneratedPaths = new Set(generatedFiles.map(f => f.path));
  
  for (const filePlan of sortedFiles) {
    if (shouldSkipFile(filePlan, alreadyGeneratedPaths)) {
      continue;
    }
    
    const result = await generateFile({
      context,
      filePlan,
      generatedFiles,
      allPlannedFiles,
      onEvent,
      dataSourcePrompt,
    });
    
    
    if (result.success) {
      const newFile = createGeneratedFile(result);
      generatedFiles.push(newFile);
      await persistFile(newFile, generatedFiles, onFileGenerated);
    } else {
    }
  }
}

/**
 * Check if we should skip generating this file
 */
function shouldSkipFile(filePlan: FilePlan, alreadyGenerated: Set<string>): boolean {
  if (filePlan.operation === 'delete') {
    return true;
  }
  
  if (alreadyGenerated.has(filePlan.path)) {
    logBatch(`Skipping ${filePlan.path} (already generated)`);
    return true;
  }
  
  return false;
}

/**
 * Create a GeneratedFile from the result
 */
function createGeneratedFile(result: { path: string; content: string }): GeneratedFile {
  return {
    path: result.path,
    content: result.content,
    type: getFileType(result.path),
  };
}

/**
 * Persist the file immediately if callback provided
 */
async function persistFile(
  file: GeneratedFile,
  allFiles: GeneratedFile[],
  onFileGenerated?: FilesGenerationOptions['onFileGenerated']
): Promise<void> {
  if (!onFileGenerated) {
    return;
  }
  
  try {
    await onFileGenerated(file, allFiles);
  } catch (err) {
    logBatch(`Failed to persist ${file.path}: ${err}`);
  }
}
