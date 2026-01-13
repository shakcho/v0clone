/**
 * Dependency Fix Fallback
 * 
 * Handles edge case: Fix intent with dependencies but no files.
 */

import type { FallbackHandler, FallbackContext } from './types';
import { log } from '../event-emitter';
import { getTargetFilePath } from './path-utils';

export const dependencyFixFallback: FallbackHandler = {
  name: 'DependencyFixFallback',
  
  shouldApply(ctx: FallbackContext): boolean {
    const { plan, intent } = ctx;
    return (
      intent.intent === 'fix' &&
      plan.files.length === 0 &&
      (plan.dependencies?.length || 0) > 0
    );
  },
  
  apply(ctx: FallbackContext): FallbackContext['plan'] {
    const { plan, intent, context } = ctx;
    
    log('Fix has dependencies but no files - adding file that needs the dependency');
    
    const targetFile = getTargetFilePath(intent.fixScope?.errorFile, context);
    
    return {
      ...plan,
      files: [{
        path: targetFile,
        operation: 'update' as const,
        reason: `Regenerate file to use newly added dependency: ${plan.dependencies?.join(', ')}`,
        updateSections: [{
          description: 'Regenerate with correct imports now that dependency is available',
        }],
      }],
    };
  },
};
