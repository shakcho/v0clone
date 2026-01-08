/**
 * Agent Orchestrator
 * 
 * Coordinates the multi-agent system for code generation.
 * 
 * Flow:
 * 1. Intent Classification → Determine create/update/fix
 * 2. Endpoint Analysis → Identify needed APIs (for create/update)
 * 3. Preflight Validation → Ensure APIs work, get missing params
 * 4. Planning → Determine which files to create/update
 * 5. Code Generation → Generate/update the files
 */

import type { DataSource, GeneratedCode, GeneratedFile } from '../../types';
import type { 
  AgentContext, 
  AgentEventCallback,
  IntentClassification,
  PlanningResult,
  AgentEvent,
} from './types';
import { intentAgent } from './intent-agent';
import { runPlanningAgent, applyPlanningFallbacks } from './planning-agent';
import { generateFiles } from './file-generation-agent';
import { logAgentEvent } from './agent-logger';
import { runPreflight, buildResolvedDataSources, type PreflightResult } from '../validation';

// ============================================================================
// Orchestrator Options
// ============================================================================

export interface OrchestratorOptions {
  projectId: string;
  generationId?: string;
  prompt: string;
  dataSources: DataSource[];
  existingCode?: GeneratedCode;
  chatHistory?: { role: 'user' | 'assistant'; content: string }[];
  parameterValues?: Record<string, Record<string, string>>;
  designSystem?: 'shadcn' | 'custom';
  onEvent?: AgentEventCallback;
  onFileGenerated?: (file: GeneratedFile, allFiles: GeneratedFile[]) => Promise<void>;
  partialProgress?: {
    plan?: PlanningResult;
    generatedFiles?: GeneratedFile[];
    intent?: IntentClassification;
  };
  debug?: boolean;
}

export interface OrchestratorResult {
  success: boolean;
  intent: IntentClassification;
  generatedCode?: GeneratedCode;
  interrupt?: {
    type: string;
    message: string;
    questions: unknown[];
  };
  error?: string;
}

// ============================================================================
// Helper Functions
// ============================================================================

// Logging context for the current orchestration
let currentLogContext: { projectId: string; generationId?: string } | null = null;

function emit(callback: AgentEventCallback | undefined, event: Omit<AgentEvent, 'timestamp'>) {
  const fullEvent: AgentEvent = { ...event, timestamp: Date.now() };
  
  // Call the callback if provided
  if (callback) {
    callback(fullEvent);
  }
  
  // Log to database for persistence (async, don't block)
  if (currentLogContext) {
    logAgentEvent({
      projectId: currentLogContext.projectId,
      generationId: currentLogContext.generationId,
      event: fullEvent,
    }).catch(() => {
      // Silently ignore logging errors
    });
  }
}

function log(agent: string, message: string) {
  console.log(`[${agent}] ${message}`);
}

// ============================================================================
// Main Orchestrator
// ============================================================================

export async function orchestrate(options: OrchestratorOptions): Promise<OrchestratorResult> {
  const { 
    projectId, 
    prompt, 
    dataSources, 
    existingCode, 
    chatHistory, 
    parameterValues, 
    onEvent, 
    onFileGenerated,
    partialProgress,
    debug 
  } = options;
  
  console.log('\n========================================');
  console.log('AGENT ORCHESTRATOR START');
  console.log('========================================');
  console.log(`Project: ${projectId}`);
  console.log(`Generation: ${options.generationId || 'TBD'}`);
  console.log(`Prompt: "${prompt.slice(0, 100)}${prompt.length > 100 ? '...' : ''}"`);
  console.log(`Data Sources: ${dataSources.length}`);
  console.log(`Existing Code: ${existingCode?.files?.length || 0} files`);
  console.log('========================================\n');
  
  // Set logging context for this orchestration run
  currentLogContext = {
    projectId,
    generationId: options.generationId,
  };
  
  // Build agent context
  const context: AgentContext = {
    userPrompt: prompt,
    projectId,
    dataSources,
    resolvedParameters: parameterValues,
    existingCode,
    chatHistory,
    debug,
  };
  
  try {
    // ========================================================================
    // Step 1: Intent Classification
    // ========================================================================
    emit(onEvent, { type: 'agent_start', agent: 'IntentClassificationAgent' });
    
    const intent = await intentAgent.execute(prompt, context);
    
    emit(onEvent, { type: 'agent_complete', agent: 'IntentClassificationAgent', data: intent });
    
    // Handle clarification
    if (intent.intent === 'clarify') {
      return handleClarification(intent, onEvent);
    }
    
    // ========================================================================
    // Step 2: Preflight Validation (for create/update with data sources)
    // ========================================================================
    const { preflightResult, resolvedDataSources } = await runPreflightIfNeeded(
      context,
      intent,
      dataSources,
      parameterValues,
      onEvent
    );
    
    // If preflight returned an interrupt, stop here
    if (preflightResult && !preflightResult.canProceed && preflightResult.interrupt) {
      return {
        success: false,
        intent,
        interrupt: {
          type: preflightResult.interrupt.type,
          message: preflightResult.interrupt.message,
          questions: preflightResult.interrupt.questions,
        },
      };
    }
    
    // Update context with resolved data sources
    context.dataSources = resolvedDataSources;
    if (preflightResult) {
      context.resolvedParameters = preflightResult.resolvedParameters;
    }
    
    // ========================================================================
    // Step 3: Planning
    // ========================================================================
    emit(onEvent, { type: 'agent_start', agent: 'PlanningAgent' });
    
    const endpointAnalysis = buildEndpointAnalysis(preflightResult);
    
    let plan = await runPlanningAgent({
      context,
      intent,
      endpointAnalysis,
      onEvent,
    });
    
    // Apply fallbacks for edge cases
    plan = applyPlanningFallbacks(plan, intent, context, prompt);
    
    log('Orchestrator', `Plan result: ${plan.files.length} files, ${plan.dependencies?.length || 0} dependencies`);
    if (plan.dependencies?.length) {
      log('Orchestrator', `Dependencies to add: ${plan.dependencies.join(', ')}`);
    }
    
    emit(onEvent, { type: 'agent_complete', agent: 'PlanningAgent', data: plan });
    
    // ========================================================================
    // Step 4: Code Generation
    // ========================================================================
    const generatedFiles = await generateFiles(
      context,
      plan.files,
      onEvent,
      onFileGenerated,
      partialProgress?.generatedFiles
    );
    
    // ========================================================================
    // Step 5: Merge with existing code (for updates)
    // ========================================================================
    const finalFiles = mergeWithExistingCode(intent, existingCode, generatedFiles);
    
    log('Orchestrator', `Merged ${generatedFiles.length} new/updated files with ${finalFiles.length - generatedFiles.length} existing files`);
    
    // ========================================================================
    // Complete
    // ========================================================================
    const generatedCode: GeneratedCode = {
      files: finalFiles,
      dependencies: {
        ...existingCode?.dependencies,
        ...Object.fromEntries((plan.dependencies || []).map(d => [d, 'latest'])),
      },
      devDependencies: {
        ...existingCode?.devDependencies,
        ...Object.fromEntries((plan.devDependencies || []).map(d => [d, 'latest'])),
      },
    };
    
    console.log('\n========================================');
    console.log('AGENT ORCHESTRATOR COMPLETE');
    console.log('========================================');
    console.log(`Intent: ${intent.intent}`);
    console.log(`Files Generated: ${generatedFiles.length}`);
    console.log(`Total Files: ${finalFiles.length}`);
    console.log('========================================\n');
    
    emit(onEvent, { type: 'done', data: { filesGenerated: generatedFiles.length, totalFiles: finalFiles.length } });
    
    return {
      success: true,
      intent,
      generatedCode,
    };
    
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    console.error('[Orchestrator] Error:', errorMsg);
    emit(onEvent, { type: 'agent_error', data: { error: errorMsg } });
    
    return {
      success: false,
      intent: { intent: 'create', confidence: 0, reasoning: 'Error occurred' },
      error: errorMsg,
    };
  }
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Handle clarification intent
 */
function handleClarification(
  intent: IntentClassification,
  onEvent?: AgentEventCallback
): OrchestratorResult {
  const rawQuestions = intent.clarifyingQuestions || [];
  
  const questionsToFormat = rawQuestions.length > 0 
    ? rawQuestions 
    : ['Could you please provide more details about what you want to build?'];
  
  const formattedQuestions = questionsToFormat.map((q, i) => ({
    id: `clarify-${i}`,
    dataSourceId: '',
    dataSourceName: 'General',
    type: 'confirmation' as const,
    question: typeof q === 'string' ? q : String(q),
    inputType: 'text' as const,
    required: true,
  }));
  
  log('Orchestrator', `Clarification needed with ${formattedQuestions.length} question(s)`);
  
  return {
    success: false,
    intent,
    interrupt: {
      type: 'clarification_needed',
      message: 'I need some clarification before I can proceed.',
      questions: formattedQuestions,
    },
  };
}

/**
 * Run preflight validation if needed
 */
async function runPreflightIfNeeded(
  context: AgentContext,
  intent: IntentClassification,
  dataSources: DataSource[],
  parameterValues: Record<string, Record<string, string>> | undefined,
  onEvent?: AgentEventCallback
): Promise<{ preflightResult: PreflightResult | null; resolvedDataSources: DataSource[] }> {
  if (dataSources.length === 0 || (intent.intent !== 'create' && intent.intent !== 'update')) {
    return { preflightResult: null, resolvedDataSources: dataSources };
  }
  
  emit(onEvent, { type: 'agent_start', agent: 'PreflightAgent' });
  
  const preflightResult = await runPreflight({
    dataSources,
    parameterValues: parameterValues || {},
    userPrompt: context.userPrompt,
    testApiCalls: true,
  });
  
  emit(onEvent, { type: 'agent_complete', agent: 'PreflightAgent', data: { canProceed: preflightResult.canProceed } });
  
  const resolvedDataSources = buildResolvedDataSources(dataSources, preflightResult.resolvedParameters);
  
  return { preflightResult, resolvedDataSources };
}

/**
 * Build endpoint analysis from preflight result
 */
function buildEndpointAnalysis(preflightResult: PreflightResult | null) {
  if (!preflightResult?.relevantEndpoints?.length) {
    return null;
  }
  
  return {
    endpoints: preflightResult.relevantEndpoints.map(re => ({
      dataSourceId: re.dataSourceId,
      path: re.endpoint.path,
      method: re.endpoint.method,
      reason: re.reason,
      isPrimaryEndpoint: false,
      requiredParameters: [],
    })),
    summary: `${preflightResult.relevantEndpoints.length} endpoints identified`,
  };
}

/**
 * Merge generated files with existing code (for updates)
 */
function mergeWithExistingCode(
  intent: IntentClassification,
  existingCode: GeneratedCode | undefined,
  generatedFiles: GeneratedFile[]
): GeneratedFile[] {
  if ((intent.intent !== 'update' && intent.intent !== 'fix') || !existingCode?.files) {
    return generatedFiles;
  }
  
  const updatedPaths = new Set(generatedFiles.map(f => f.path));
  const keptFiles = existingCode.files.filter(f => !updatedPaths.has(f.path));
  
  return [...keptFiles, ...generatedFiles];
}

export default orchestrate;
