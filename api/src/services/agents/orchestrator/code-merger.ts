/**
 * Code Merger
 * 
 * Merges generated files with existing code for update/fix operations.
 */

import type { GeneratedCode, GeneratedFile } from '../../../types';
import type { IntentClassification } from '../types';

/**
 * Merge generated files with existing code
 * 
 * For update/fix intents, keeps existing files that weren't regenerated
 * and replaces files that were regenerated.
 */
export function mergeWithExistingCode(
  intent: IntentClassification,
  existingCode: GeneratedCode | undefined,
  generatedFiles: GeneratedFile[]
): GeneratedFile[] {
  if (!shouldMerge(intent, existingCode)) {
    return generatedFiles;
  }
  
  const updatedPaths = new Set(generatedFiles.map(f => f.path));
  const keptFiles = existingCode!.files.filter(f => !updatedPaths.has(f.path));
  
  return [...keptFiles, ...generatedFiles];
}

/**
 * Determine if we should merge with existing code
 */
function shouldMerge(
  intent: IntentClassification,
  existingCode: GeneratedCode | undefined
): boolean {
  const isUpdateOrFix = intent.intent === 'update' || intent.intent === 'fix';
  const hasExistingFiles = !!existingCode?.files?.length;
  
  return isUpdateOrFix && hasExistingFiles;
}

/**
 * Build the final generated code object
 */
export function buildGeneratedCode(
  finalFiles: GeneratedFile[],
  existingCode: GeneratedCode | undefined,
  newDependencies: string[],
  newDevDependencies: string[]
): GeneratedCode {
  return {
    files: finalFiles,
    dependencies: {
      ...existingCode?.dependencies,
      ...Object.fromEntries(newDependencies.map(d => [d, 'latest'])),
    },
    devDependencies: {
      ...existingCode?.devDependencies,
      ...Object.fromEntries(newDevDependencies.map(d => [d, 'latest'])),
    },
  };
}
