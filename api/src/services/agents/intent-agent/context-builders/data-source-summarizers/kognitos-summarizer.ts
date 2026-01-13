/**
 * Kognitos Data Source Summarizer
 */

import type { DataSource, KognitosAutomation } from '../../../../../types';
import type { DataSourceSummarizer } from './types';

const MAX_ENGLISH_CODE_LENGTH = 800; // Increased to provide more context

export const kognitosSummarizer: DataSourceSummarizer = {
  type: 'kognitos',

  summarize(ds: DataSource): string[] {
    const kognitos = ds.schema?.parsed?.kognitos;
    const parts: string[] = [];

    if (!kognitos?.automations?.length) {
      parts.push('Automations: Schema not yet loaded');
      return parts;
    }

    parts.push(`Kognitos Automations: ${kognitos.automations.length} available`);
    parts.push('');
    parts.push('IMPORTANT: Each automation represents a specific business process.');
    parts.push('When user asks to "Create UI for automation", they want a UI specifically designed for THAT automation\'s functionality,');
    parts.push('NOT a generic list of automations or automation trigger page.');
    parts.push('');

    for (const automation of kognitos.automations) {
      parts.push(...summarizeAutomation(automation));
    }

    return parts;
  },
};

/**
 * Summarize a single automation
 * Uses englishCode which contains full knowledge about inputs and outputs
 */
function summarizeAutomation(automation: KognitosAutomation): string[] {
  const displayName = automation.displayName || automation.name || automation.id;
  const parts: string[] = [`  Automation: "${displayName}" (ID: ${automation.id})`];

  // Use englishCode for full context about what the automation does
  if (automation.englishCode) {
    const truncated = automation.englishCode.length > MAX_ENGLISH_CODE_LENGTH
      ? `${automation.englishCode.slice(0, MAX_ENGLISH_CODE_LENGTH)}... [truncated]`
      : automation.englishCode;
    parts.push(`    What it does (EnglishCode):`);
    parts.push(`    ${truncated.replace(/\n/g, '\n    ')}`); // Indent each line
    parts.push('');
    parts.push('    👉 This EnglishCode describes the ACTUAL functionality of the automation.');
    parts.push('    When creating a UI, design it around THIS specific functionality, NOT a generic automation list.');
  } else if (automation.description) {
    // Fallback to description if englishCode not available
    parts.push(`    Description: ${automation.description}`);
  }

  if (automation.inputSpecs?.length) {
    const inputs = automation.inputSpecs
      .map(i => {
        const required = i.required ? ' (required)' : ' (optional)';
        const type = i.type ? ` - Type: ${i.type}` : '';
        const desc = i.description ? ` - ${i.description}` : '';
        return `      • ${i.name}${required}${type}${desc}`;
      });
    parts.push(`    Input Parameters:`);
    parts.push(...inputs);
  }

  parts.push(''); // Empty line between automations

  return parts;
}
