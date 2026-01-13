/**
 * Module Error Fallback
 * 
 * Handles module errors (not Radix) with no dependencies in plan.
 */

import type { FallbackHandler, FallbackContext } from './types';
import { log } from '../event-emitter';
import { getTargetFilePath, findMatchingFileInContext } from './path-utils';

export const moduleErrorFallback: FallbackHandler = {
  name: 'ModuleErrorFallback',
  
  shouldApply(ctx: FallbackContext): boolean {
    const { plan, intent, userPrompt } = ctx;
    return (
      intent.intent === 'fix' &&
      plan.files.length === 0 &&
      (plan.dependencies?.length || 0) === 0 &&
      isNonRadixModuleError(userPrompt)
    );
  },
  
  apply(ctx: FallbackContext): FallbackContext['plan'] {
    const { plan, intent, context, userPrompt } = ctx;
    
    log('Non-Radix module error detected but no dependencies - extracting from error');
    
    const missingModule = extractMissingModule(userPrompt);
    if (!missingModule) {
      return plan;
    }
    
    log(`Extracted missing module: ${missingModule}`);
    
    const targetFile = findTargetFile(intent.fixScope?.errorFile, missingModule, context);
    
    log(`Auto-added dependency ${missingModule} and file ${targetFile}`);
    
    return {
      ...plan,
      dependencies: [...(plan.dependencies || []), missingModule],
      files: [{
        path: targetFile,
        operation: 'update' as const,
        reason: `Regenerate file after adding missing dependency: ${missingModule}`,
        updateSections: [{
          description: `Regenerate to properly use ${missingModule} now that it is installed`,
        }],
      }],
    };
  },
};

/**
 * Check if this is a module error but not Radix
 */
function isNonRadixModuleError(userPrompt: string): boolean {
  const promptLower = userPrompt.toLowerCase();
  const isModuleError = 
    promptLower.includes('module not found') || 
    promptLower.includes("can't resolve") ||
    promptLower.includes('is not exported from') ||
    promptLower.includes('cannot find module');
    
  const isRadix = promptLower.includes('@radix-ui');
  
  return isModuleError && !isRadix;
}

/**
 * Extract the missing module name from the error
 */
function extractMissingModule(userPrompt: string): string | null {
  const match = userPrompt.match(
    /(?:can't resolve|module not found|cannot find module)[:\s]*['"]?(@?[a-zA-Z0-9\-\/]+)['"]?/i
  );
  return match ? match[1] : null;
}

/**
 * Find the target file for the fix
 */
function findTargetFile(
  errorFile: string | undefined,
  missingModule: string,
  context: FallbackContext['context']
): string {
  // First try to match the error file against existing files
  const matchedFile = findMatchingFileInContext(errorFile, context);
  if (matchedFile) {
    return matchedFile;
  }
  
  // If error file was provided but not found, normalize and use it
  if (errorFile) {
    return getTargetFilePath(errorFile);
  }
  
  // Search for file containing the import
  const fileWithImport = context.existingCode?.files?.find(f => 
    f.content.includes(`from '${missingModule}'`) || 
    f.content.includes(`from "${missingModule}"`)
  );
  
  return fileWithImport?.path || 'app/page.tsx';
}
