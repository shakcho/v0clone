/**
 * Radix Import Fallback
 * 
 * Handles Radix UI import errors - needs to fix imports to use shadcn wrappers.
 */

import type { FallbackHandler, FallbackContext } from './types';
import { log } from '../event-emitter';
import { getTargetFilePath, findMatchingFileInContext } from './path-utils';

export const radixImportFallback: FallbackHandler = {
  name: 'RadixImportFallback',
  
  shouldApply(ctx: FallbackContext): boolean {
    const { plan, intent, userPrompt } = ctx;
    return (
      intent.intent === 'fix' &&
      plan.files.length === 0 &&
      isRadixImportError(userPrompt)
    );
  },
  
  apply(ctx: FallbackContext): FallbackContext['plan'] {
    const { plan, intent, context, userPrompt } = ctx;
    
    log('Radix UI import error - need to fix imports to use @/components/ui/*');
    
    const radixComponent = extractRadixComponent(userPrompt);
    const targetFile = findTargetFile(intent.fixScope?.errorFile, radixComponent, context);
    
    log(`Added ${targetFile} to fix Radix import (use shadcn wrapper instead)`);
    
    return {
      ...plan,
      files: [{
        path: targetFile,
        operation: 'update' as const,
        reason: `Fix Radix UI import - change from @radix-ui/react-${radixComponent || 'xxx'} to @/components/ui/${radixComponent || 'component'}`,
        updateSections: [{
          description: 'Replace direct @radix-ui imports with shadcn component imports from @/components/ui/*. The shadcn wrappers are already available.',
        }],
      }],
    };
  },
};

/**
 * Check if the error is a Radix UI import error
 */
function isRadixImportError(userPrompt: string): boolean {
  const promptLower = userPrompt.toLowerCase();
  const isModuleError = 
    promptLower.includes('module not found') || 
    promptLower.includes("can't resolve") ||
    promptLower.includes('is not exported from') ||
    promptLower.includes('cannot find module');
    
  return isModuleError && promptLower.includes('@radix-ui');
}

/**
 * Extract the Radix component name from the error
 */
function extractRadixComponent(userPrompt: string): string | null {
  const match = userPrompt.match(/@radix-ui\/react-([a-z\-]+)/i);
  return match ? match[1] : null;
}

/**
 * Find the target file for the fix
 */
function findTargetFile(
  errorFile: string | undefined,
  radixComponent: string | null,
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
  
  // Search for file containing the radix import
  if (radixComponent && context.existingCode?.files) {
    const fileWithImport = context.existingCode.files.find(f => 
      f.content.includes(`@radix-ui/react-${radixComponent}`)
    );
    if (fileWithImport) {
      return fileWithImport.path;
    }
  }
  
  return 'app/page.tsx';
}
