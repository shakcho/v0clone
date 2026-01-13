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
 * Build existing files info for the prompt
 */
function buildExistingFilesInfo(context: PlanningAgentOptions['context']): ExistingFileInfo[] {
  return context.existingCode?.files?.map(f => ({
    path: f.path,
    size: f.content.length,
  })) || [];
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
