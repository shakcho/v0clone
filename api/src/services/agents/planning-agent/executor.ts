/**
 * Planning Agent Executor
 * 
 * Main execution logic for the planning agent.
 */

import { anthropic } from '@ai-sdk/anthropic';
import { generateText } from 'ai';
import type { PlanningResult } from '../types';
import type { PlanningAgentOptions, ExistingFileInfo, DataSourceInfo } from './types';
import { PLANNING_MODEL } from '../constants';
import { buildPlanningSystemPrompt, buildPlanningUserMessage } from '../prompts';
import { logAgentPrompt, logAgentResponse } from '../agent-logger';
import { emit, log } from './event-emitter';
import { filterPreInstalledDependencies } from './dependency-filter';

const AGENT_NAME = 'PlanningAgent';

/**
 * Run the planning agent to determine what files need to be created/updated
 */
export async function runPlanningAgent(options: PlanningAgentOptions): Promise<PlanningResult> {
  const { context, intent, endpointAnalysis, onEvent } = options;
  
  log(`Planning for intent: ${intent.intent}`);
  emit(onEvent, { type: 'agent_start', agent: AGENT_NAME, data: { intent: intent.intent } });
  
  const existingFiles = buildExistingFilesInfo(context);
  const dataSources = buildDataSourcesInfo(context);
  
  const systemPrompt = buildPlanningSystemPrompt(intent);
  const userMessage = buildPlanningUserMessage(
    context.userPrompt,
    existingFiles,
    dataSources,
    endpointAnalysis,
    intent.intent
  );

  try {
    const plan = await executeLLMPlanning(context.projectId, systemPrompt, userMessage);
    const filteredPlan = filterPreInstalledDependencies(plan);
    
    log(`Plan: ${filteredPlan.files.length} file(s) to ${intent.intent}`);
    emit(onEvent, { type: 'plan_ready', agent: AGENT_NAME, data: filteredPlan });
    
    return filteredPlan;
  } catch (error) {
    log(`Error: ${error}`);
    throw error;
  }
}

/**
 * Patterns to detect in files for better context understanding
 */
const IMPORTANT_PATTERNS = {
  databaseConnection: [
    /DATABASE_URL/i,
    /connectionString/i,
    /postgres(ql)?:\/\//i,
    /process\.env\.(DATABASE|DB)/i,
    /new Client\(/i,
    /prisma/i,
    /drizzle/i,
  ],
  envFile: [
    /^[A-Z_]+=.+$/m, // Environment variable format
  ],
  apiConfig: [
    /API_KEY/i,
    /API_URL/i,
    /BASE_URL/i,
  ],
} as const;

/**
 * Build existing files info for the prompt
 */
function buildExistingFilesInfo(context: PlanningAgentOptions['context']): ExistingFileInfo[] {
  return context.existingCode?.files?.map(f => {
    const patterns = detectPatterns(f.content, f.path);
    const isConfigFile = f.path.includes('.env') || f.path.includes('config') || patterns.length > 0;
    
    return {
      path: f.path,
      size: f.content.length,
      patterns: patterns.length > 0 ? patterns : undefined,
      // Include content preview for config files (limited to 500 chars)
      contentPreview: isConfigFile ? f.content.slice(0, 500) : undefined,
    };
  }) || [];
}

/**
 * Detect important patterns in file content
 */
function detectPatterns(content: string, path: string): string[] {
  const patterns: string[] = [];
  
  // Check if this is an env file by path
  if (path.includes('.env')) {
    patterns.push('ENV_FILE');
  }
  
  // Check for database connection patterns
  for (const pattern of IMPORTANT_PATTERNS.databaseConnection) {
    if (pattern.test(content)) {
      patterns.push('DATABASE_CONNECTION');
      break;
    }
  }
  
  // Check for env file patterns (if not already detected by path)
  if (!patterns.includes('ENV_FILE')) {
    for (const pattern of IMPORTANT_PATTERNS.envFile) {
      if (pattern.test(content) && path.includes('.env')) {
        patterns.push('ENV_FILE');
        break;
      }
    }
  }
  
  // Check for API config patterns
  for (const pattern of IMPORTANT_PATTERNS.apiConfig) {
    if (pattern.test(content)) {
      patterns.push('API_CONFIG');
      break;
    }
  }
  
  return patterns;
}

/**
 * Build data sources info for the prompt
 */
function buildDataSourcesInfo(context: PlanningAgentOptions['context']): DataSourceInfo[] {
  return context.dataSources.map(ds => ({
    name: ds.name,
    type: ds.type,
  }));
}

/**
 * Execute the LLM call for planning
 */
async function executeLLMPlanning(
  projectId: string,
  systemPrompt: string,
  userMessage: string
): Promise<PlanningResult> {
  const startTime = Date.now();
  
  // Log the prompt (async, don't block)
  logAgentPrompt({
    projectId,
    agentName: AGENT_NAME,
    systemPrompt,
    userPrompt: userMessage,
  }).catch(() => {});
  
  const result = await generateText({
    model: anthropic(PLANNING_MODEL),
    system: systemPrompt,
    prompt: userMessage,
    temperature: 0.2,
  });
  
  const durationMs = Date.now() - startTime;
  log(`Planning complete in ${(durationMs / 1000).toFixed(1)}s`);
  
  // Log the response (async, don't block)
  logAgentResponse({
    projectId,
    agentName: AGENT_NAME,
    response: result.text,
    durationMs,
  }).catch(() => {});
  
  return parseResponse(result.text);
}

/**
 * Parse the LLM response into a PlanningResult
 */
function parseResponse(text: string): PlanningResult {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error('Failed to parse planning response');
  }
  
  return JSON.parse(jsonMatch[0]) as PlanningResult;
}
