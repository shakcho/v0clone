/**
 * Code Summary Builder
 * 
 * Builds a summary of existing code for context.
 */

import type { AgentContext } from '../../types';

/**
 * Build a summary of existing code for context
 */
export function buildExistingCodeSummary(context: AgentContext): string {
  if (!context.existingCode?.files?.length) {
    return 'No existing code - this is a new project.';
  }
  
  const files = context.existingCode.files;
  const parts = [
    `Existing code has ${files.length} file(s):`,
    ...files.map(f => `- ${f.path} (${f.content.length} chars)`),
  ];
  
  return parts.join('\n');
}
