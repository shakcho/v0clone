/**
 * Intent Agent Executor
 * 
 * Main execution logic for the intent classification agent.
 * Orchestrates context building, LLM classification, and fallback handling.
 */

import { anthropic } from '@ai-sdk/anthropic';
import { generateText } from 'ai';
import type { AgentContext, IntentClassification } from '../types';
import { buildIntentAgentContext } from './context-builders';
import { buildSystemPrompt, buildUserMessage } from './prompt-builder';
import { parseClassificationResponse, createDefaultClassification } from './response-parser';
import { classifyWithFallback } from './fallback-classifier';
import { logAgentPrompt, logAgentResponse } from '../agent-logger';
import { logger } from '../../../lib/logger';

const MODEL = 'claude-sonnet-4-5-20250929';
const AGENT_NAME = 'IntentClassificationAgent';

// Create intent agent logger
const log = logger.child({ scope: 'intent-agent' });

/**
 * Execute intent classification
 */
export async function executeIntentClassification(
  userPrompt: string,
  context: AgentContext
): Promise<IntentClassification> {
  logContextInfo(context);
  
  const intentContext = buildIntentAgentContext(context);
  
  try {
    return await classifyWithLLM(userPrompt, intentContext);
  } catch (error) {
    log.error({ err: error }, 'Classification error');
    return classifyWithFallback(userPrompt, context);
  }
}

/**
 * Log context information for debugging
 */
function logContextInfo(context: AgentContext): void {
  log.info({
    dataSources: context.dataSources?.length || 0,
    existingFiles: context.existingCode?.files?.length || 0,
    chatHistory: context.chatHistory?.length || 0,
  }, 'Analyzing user intent');
}

/**
 * Classify intent using LLM
 */
async function classifyWithLLM(
  userPrompt: string,
  intentContext: ReturnType<typeof buildIntentAgentContext>
): Promise<IntentClassification> {
  const startTime = Date.now();
  
  const systemPrompt = buildSystemPrompt();
  const userMessage = buildUserMessage(userPrompt, intentContext);
  
  // Log prompts for debugging (async, don't block)
  logAgentPrompt({
    projectId: 'intent-classification', // No projectId available here, use placeholder
    agentName: AGENT_NAME,
    systemPrompt,
    userPrompt: userMessage,
  }).catch(() => {});
  
  const result = await generateText({
    model: anthropic(MODEL),
    system: systemPrompt,
    prompt: userMessage,
    temperature: 0.1,
  });
  
  const durationMs = Date.now() - startTime;
  log.info({ durationMs, durationSec: (durationMs / 1000).toFixed(1) }, 'Classification complete');
  
  // Log response for debugging (async, don't block)
  logAgentResponse({
    projectId: 'intent-classification',
    agentName: AGENT_NAME,
    response: result.text,
    durationMs,
  }).catch(() => {});
  
  const parseResult = parseClassificationResponse(result.text);
  
  if (!parseResult.success) {
    log.error({ error: parseResult.error }, 'Failed to parse classification response');
    return createDefaultClassification('Failed to parse response, defaulting to create');
  }
  
  const classification = parseResult.classification;
  logClassificationResult(classification);
  
  return classification;
}

/**
 * Log classification result
 */
function logClassificationResult(classification: IntentClassification): void {
  const confidence = (classification.confidence * 100).toFixed(0);
  log.info({
    intent: classification.intent,
    confidence: `${confidence}%`,
    reasoning: classification.reasoning,
    fixScope: classification.fixScope,
  }, 'Intent classified');
}
