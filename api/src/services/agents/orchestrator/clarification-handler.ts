/**
 * Clarification Handler
 * 
 * Handles the clarification intent by formatting questions for the user.
 */

import type { IntentClassification, AgentEventCallback } from '../types';
import type { OrchestratorResult } from './types';
import { log } from './event-emitter';

/**
 * Handle clarification intent
 */
export function handleClarification(
  intent: IntentClassification,
  _onEvent?: AgentEventCallback
): OrchestratorResult {
  const questions = formatClarifyingQuestions(intent.clarifyingQuestions);
  
  log('Orchestrator', `Clarification needed with ${questions.length} question(s)`);
  
  return {
    success: false,
    intent,
    interrupt: {
      type: 'clarification_needed',
      message: 'I need some clarification before I can proceed.',
      questions,
    },
  };
}

/**
 * Format clarifying questions for the response
 */
function formatClarifyingQuestions(rawQuestions?: string[]): FormattedQuestion[] {
  const questionsToFormat = rawQuestions?.length 
    ? rawQuestions 
    : ['Could you please provide more details about what you want to build?'];
  
  return questionsToFormat.map((q, i) => ({
    id: `clarify-${i}`,
    dataSourceId: '',
    dataSourceName: 'General',
    type: 'confirmation' as const,
    question: typeof q === 'string' ? q : String(q),
    inputType: 'text' as const,
    required: true,
  }));
}

/**
 * Formatted question structure
 */
interface FormattedQuestion {
  id: string;
  dataSourceId: string;
  dataSourceName: string;
  type: 'confirmation';
  question: string;
  inputType: 'text';
  required: boolean;
}
