/**
 * Empty Fix Fallback
 * 
 * Last resort: Fix intent with no files and no dependencies.
 * Also tries to extract file information from the error message if fixScope is missing.
 */

import type { FallbackHandler, FallbackContext } from './types';
import { log } from '../event-emitter';
import { findMatchingFileInContext, extractFileFromError } from './path-utils';

export const emptyFixFallback: FallbackHandler = {
  name: 'EmptyFixFallback',
  
  shouldApply(ctx: FallbackContext): boolean {
    const { plan, intent } = ctx;
    return (
      intent.intent === 'fix' &&
      plan.files.length === 0 &&
      (plan.dependencies?.length || 0) === 0
    );
  },
  
  apply(ctx: FallbackContext): FallbackContext['plan'] {
    const { plan, intent, context, userPrompt } = ctx;
    
    log('WARNING: Fix intent but no files or dependencies in plan - checking error context');
    
    // Try to find file from fixScope.errorFile
    let matchingFile = findMatchingFileInContext(intent.fixScope?.errorFile, context);
    
    // If no match from fixScope, try to extract file from the user prompt (error message)
    if (!matchingFile) {
      const extracted = extractFileFromError(userPrompt);
      if (extracted.file) {
        log(`Extracted file from error message: ${extracted.file}`);
        matchingFile = findMatchingFileInContext(extracted.file, context);
        
        // If still no match but we have a file path, use it directly
        if (!matchingFile && extracted.file) {
          matchingFile = extracted.file;
        }
      }
    }
    
    if (matchingFile) {
      log(`Added ${matchingFile} to plan based on error context`);
      return createPlanWithFile(plan, matchingFile, intent.fixScope?.errorDescription);
    }
    
    // Default to app/page.tsx if we have existing files
    if (context.existingCode?.files?.length) {
      log('No matching file found, defaulting to app/page.tsx');
      return createPlanWithFile(plan, 'app/page.tsx', intent.fixScope?.errorDescription);
    }
    
    return plan;
  },
};

/**
 * Create a plan with a single file to fix
 */
function createPlanWithFile(
  plan: FallbackContext['plan'],
  filePath: string,
  errorDescription?: string
): FallbackContext['plan'] {
  return {
    ...plan,
    files: [{
      path: filePath,
      operation: 'update' as const,
      reason: `Fix error in this file: ${errorDescription || 'Unknown error'}`,
      updateSections: [{
        description: errorDescription || 'Fix the error',
      }],
    }],
  };
}
