/**
 * Intent Classification Agent
 * 
 * Analyzes the user's message to determine their intent:
 * - CREATE: Build something new from scratch
 * - UPDATE: Modify/improve existing code
 * - FIX: Fix a specific bug or error
 * - CLARIFY: Need more information
 */

import { anthropic } from '@ai-sdk/anthropic';
import { generateText } from 'ai';
import type { Agent, AgentContext, IntentClassification } from './types';

const MODEL = 'claude-sonnet-4-5-20250929';

/**
 * Build a summary of existing code for context
 */
function buildExistingCodeSummary(context: AgentContext): string {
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

/**
 * Build chat history summary
 */
function buildChatHistorySummary(context: AgentContext): string {
  if (!context.chatHistory?.length) {
    return 'No previous conversation.';
  }
  
  // Only include last 5 messages for context
  const recentHistory = context.chatHistory.slice(-5);
  return recentHistory
    .map(m => `${m.role.toUpperCase()}: ${m.content.slice(0, 200)}${m.content.length > 200 ? '...' : ''}`)
    .join('\n');
}

export const intentAgent: Agent<string, IntentClassification> = {
  name: 'IntentClassificationAgent',
  description: 'Classifies user intent as create, update, fix, or clarify',
  
  async execute(userPrompt: string, context: AgentContext): Promise<IntentClassification> {
    console.log(`[${this.name}] Analyzing user intent...`);
    
    const existingCodeSummary = buildExistingCodeSummary(context);
    const chatHistorySummary = buildChatHistorySummary(context);
    
    const systemPrompt = `You are an Intent Classification Agent. Your job is to analyze a user's message and determine their intent.

## Intent Types

1. **CREATE** - The user wants to build something new from scratch
   - Keywords: "create", "build", "make", "generate", "new"
   - Context: No existing code OR user explicitly wants to start over
   
2. **UPDATE** - The user wants to modify/improve existing code
   - Keywords: "add", "change", "update", "improve", "modify", "also", "now"
   - Context: There IS existing code and user wants to build on it
   - Example: "Add a search bar" (when there's already a UI)
   - Example: "Change the color to blue"
   - Example: "Also add filtering"
   
3. **FIX** - The user wants to fix a specific bug or error, or retry a failed operation
   - Keywords: "fix", "error", "bug", "broken", "not working", "crash", "try again", "retry", "not loading", "failed"
   - Context: User mentions a specific problem OR wants to retry
   - Example: "The button doesn't work"
   - Example: "Fix the TypeError on line 42"
   - Example: "Try again" (when there's existing code that isn't working)
   - Example: "The UI is not loading"
   
4. **CLARIFY** - You need more information to proceed
   - The request is too vague
   - Contradictory requirements
   - Missing critical information

## Decision Logic

1. If there's NO existing code → likely CREATE
2. If there IS existing code AND user talks about changes/additions → likely UPDATE
3. If user mentions errors/bugs/not working/try again → likely FIX
4. If user says "try again", "retry", "please fix" with existing code → FIX (use same data sources)
5. If request is unclear → CLARIFY

IMPORTANT: When the intent is FIX or UPDATE, the system will automatically use the SAME data sources as the previous generation. Do not suggest changing data sources.

## Response Format (JSON)

{
  "intent": "create" | "update" | "fix" | "clarify",
  "confidence": 0.0-1.0,
  "reasoning": "Brief explanation of why this intent was chosen",
  "updateScope": {  // Only for UPDATE intent
    "affectedFiles": ["app/page.tsx", "components/..."],
    "changeType": "add_feature" | "modify_feature" | "remove_feature" | "styling" | "refactor",
    "changeSummary": "What will be changed"
  },
  "fixScope": {  // Only for FIX intent
    "errorDescription": "The error to fix",
    "errorFile": "file path if known",
    "errorLine": 42
  },
  "clarifyingQuestions": ["Question 1", "Question 2"]  // Only for CLARIFY intent
}`;

    const userMessage = `## Existing Code Status
${existingCodeSummary}

## Recent Conversation
${chatHistorySummary}

## Current User Message
"${userPrompt}"

Classify the user's intent.`;

    try {
      const startTime = Date.now();
      
      const result = await generateText({
        model: anthropic(MODEL),
        system: systemPrompt,
        prompt: userMessage,
        temperature: 0.1,
      });
      
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      console.log(`[${this.name}] Classification complete in ${elapsed}s`);
      
      // Parse the JSON response
      const text = result.text.trim();
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      
      if (!jsonMatch) {
        console.error(`[${this.name}] Failed to parse JSON:`, text);
        // Default to create if parsing fails
        return {
          intent: 'create',
          confidence: 0.5,
          reasoning: 'Failed to parse response, defaulting to create',
        };
      }
      
      const classification = JSON.parse(jsonMatch[0]) as IntentClassification;
      
      console.log(`[${this.name}] Intent: ${classification.intent} (${(classification.confidence * 100).toFixed(0)}% confidence)`);
      console.log(`[${this.name}] Reasoning: ${classification.reasoning}`);
      
      return classification;
    } catch (error) {
      console.error(`[${this.name}] Error:`, error);
      
      // Fallback based on simple heuristics
      const hasExistingCode = context.existingCode?.files?.length ?? 0 > 0;
      const promptLower = userPrompt.toLowerCase();
      
      if (promptLower.includes('fix') || promptLower.includes('error') || promptLower.includes('bug')) {
        return { intent: 'fix', confidence: 0.6, reasoning: 'Keyword-based fallback' };
      }
      
      if (hasExistingCode && (
        promptLower.includes('add') || 
        promptLower.includes('change') || 
        promptLower.includes('update') ||
        promptLower.includes('also')
      )) {
        return { intent: 'update', confidence: 0.6, reasoning: 'Keyword-based fallback' };
      }
      
      return { intent: 'create', confidence: 0.5, reasoning: 'Default fallback' };
    }
  },
};

export default intentAgent;

