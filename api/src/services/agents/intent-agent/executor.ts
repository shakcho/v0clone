/**
 * Intent Agent Executor
 * 
 * Main execution logic for the intent classification agent.
 * Orchestrates context building, LLM classification, and fallback handling.
 */

import { anthropic } from '@ai-sdk/anthropic';
import { generateText, stepCountIs } from 'ai';
import type { AgentContext, IntentClassification } from '../types';
import { buildIntentAgentContext } from './context-builders';
import { buildSystemPrompt, buildUserMessage } from './prompt-builder';
import { parseClassificationResponse, createDefaultClassification } from './response-parser';
import { classifyWithFallback } from './fallback-classifier';
import { logAgentPrompt, logAgentResponse } from '../agent-logger';
import { createIntentAgentTools, INTENT_AGENT_TOOLS_PROMPT } from '../tools';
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
 * Check if user prompt mentions specific code identifiers that need searching
 */
function mentionsCodeIdentifiers(userPrompt: string): boolean {
  // Patterns that suggest user is referencing specific code
  const codePatterns = [
    /\b(method|function|variable|constant|class)\s+\w+/i,
    /\b\w+(?:Method|Function|Handler|Service|Client|Manager)\b/,
    /\bthe\s+\w+\s+(?:method|function|uses?|has|returns?|is)\b/i,
    /\b(?:default\s+value|default\s+for)\s+\w+/i,
    /\b(?:fix|update|change)\s+(?:the\s+)?\w+(?:Handler|Method|Function)\b/i,
    // camelCase or PascalCase identifiers that look like code
    /\b[a-z]+[A-Z][a-zA-Z]+\b/,
  ];
  
  return codePatterns.some(pattern => pattern.test(userPrompt));
}

/**
 * Extract potential code identifiers from user prompt
 */
function extractCodeIdentifiers(userPrompt: string): string[] {
  const identifiers: string[] = [];
  
  // Look for camelCase identifiers (likely function/method names)
  const camelCaseMatches = userPrompt.match(/\b[a-z]+[A-Z][a-zA-Z]+\b/g);
  if (camelCaseMatches) {
    identifiers.push(...camelCaseMatches);
  }
  
  // Look for PascalCase identifiers (likely class names)
  const pascalCaseMatches = userPrompt.match(/\b[A-Z][a-z]+[A-Z][a-zA-Z]+\b/g);
  if (pascalCaseMatches) {
    identifiers.push(...pascalCaseMatches);
  }
  
  // Look for SCREAMING_SNAKE_CASE (likely constants)
  const constantMatches = userPrompt.match(/\b[A-Z][A-Z_]+[A-Z]\b/g);
  if (constantMatches) {
    identifiers.push(...constantMatches);
  }
  
  return [...new Set(identifiers)]; // Remove duplicates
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
    projectId: 'intent-classification',
    agentName: AGENT_NAME,
    systemPrompt,
    userPrompt: userMessage,
  }).catch(() => {});
  
  // Check if we need code search tools
  const needsCodeSearch = mentionsCodeIdentifiers(userPrompt) && 
    (intentContext.existingFiles?.length ?? 0) > 0;
  
  if (needsCodeSearch) {
    log.info('User prompt mentions code identifiers - enabling grep_files tool');
    const codeIdentifiers = extractCodeIdentifiers(userPrompt);
    log.info({ identifiers: codeIdentifiers }, 'Extracted potential code identifiers');
  }
  
  // Use tools when we have existing code and user might reference specific code
  const result = needsCodeSearch 
    ? await classifyWithTools(systemPrompt, userMessage, intentContext)
    : await classifyWithoutTools(systemPrompt, userMessage);
  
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
 * Classify without tools (simple/fast path)
 */
async function classifyWithoutTools(
  systemPrompt: string,
  userMessage: string
): Promise<{ text: string }> {
  return await generateText({
    model: anthropic(MODEL),
    system: systemPrompt,
    prompt: userMessage,
    temperature: 0.1,
  });
}

/**
 * Classify with tools for code discovery
 */
async function classifyWithTools(
  systemPrompt: string,
  userMessage: string,
  intentContext: ReturnType<typeof buildIntentAgentContext>
): Promise<{ text: string }> {
  const existingFiles = intentContext.existingFiles || [];
  
  // Create tools from registry
  const tools = createIntentAgentTools({
    files: existingFiles,
    agentName: AGENT_NAME,
  });
  
  const toolSystemPrompt = systemPrompt + INTENT_AGENT_TOOLS_PROMPT;

  const result = await generateText({
    model: anthropic(MODEL),
    system: toolSystemPrompt,
    prompt: userMessage,
    temperature: 0.1,
    tools,
    stopWhen: stepCountIs(3), // Limit tool iterations
  });
  
  // When using tools, we need to get the final text response
  let finalText = result.text;
  
  // If there were steps, use the last step's text
  if (result.steps && result.steps.length > 0) {
    log.info({ stepCount: result.steps.length }, 'Multi-step classification with tools');
    for (let i = result.steps.length - 1; i >= 0; i--) {
      const stepText = result.steps[i].text || '';
      if (stepText.trim()) {
        finalText = stepText;
        break;
      }
    }
  }
  
  return { text: finalText };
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
