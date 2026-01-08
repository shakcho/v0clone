/**
 * Planning Agent
 * 
 * Determines which files need to be created, updated, or deleted
 * based on the user's request and current codebase state.
 */

import { anthropic } from '@ai-sdk/anthropic';
import { generateText } from 'ai';
import type { 
  AgentContext, 
  AgentEventCallback,
  IntentClassification,
  EndpointAnalysisResult,
  PlanningResult,
} from './types';
import { PLANNING_MODEL, PRE_INSTALLED_DEPENDENCIES } from './constants';
import { buildPlanningSystemPrompt, buildPlanningUserMessage } from './prompts';
import { logAgentPrompt, logAgentResponse } from './agent-logger';

// ============================================================================
// Helper Functions
// ============================================================================

function emit(callback: AgentEventCallback | undefined, event: Omit<import('./types').AgentEvent, 'timestamp'>) {
  if (callback) {
    callback({ ...event, timestamp: Date.now() });
  }
}

function log(context: AgentContext, message: string) {
  console.log(`[PlanningAgent] ${message}`);
}

// ============================================================================
// Planning Agent
// ============================================================================

export interface PlanningAgentOptions {
  context: AgentContext;
  intent: IntentClassification;
  endpointAnalysis: EndpointAnalysisResult | null;
  onEvent?: AgentEventCallback;
}

/**
 * Run the planning agent to determine what files need to be created/updated
 */
export async function runPlanningAgent(options: PlanningAgentOptions): Promise<PlanningResult> {
  const { context, intent, endpointAnalysis, onEvent } = options;
  const agentName = 'PlanningAgent';
  
  log(context, `Planning for intent: ${intent.intent}`);
  emit(onEvent, { type: 'agent_start', agent: agentName, data: { intent: intent.intent } });
  
  // Build context for the planning prompt
  const existingFiles = context.existingCode?.files?.map(f => ({
    path: f.path,
    size: f.content.length,
  })) || [];
  
  const dataSources = context.dataSources.map(ds => ({
    name: ds.name,
    type: ds.type,
  }));
  
  const systemPrompt = buildPlanningSystemPrompt(intent);
  const userMessage = buildPlanningUserMessage(
    context.userPrompt,
    existingFiles,
    dataSources,
    endpointAnalysis,
    intent.intent
  );

  try {
    const startTime = Date.now();
    
    // Log the prompt (async, don't block)
    logAgentPrompt({
      projectId: context.projectId,
      agentName,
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
    const elapsed = (durationMs / 1000).toFixed(1);
    log(context, `Planning complete in ${elapsed}s`);
    
    // Log the response (async, don't block)
    logAgentResponse({
      projectId: context.projectId,
      agentName,
      response: result.text,
      durationMs,
    }).catch(() => {});
    
    const jsonMatch = result.text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('Failed to parse planning response');
    }
    
    let plan = JSON.parse(jsonMatch[0]) as PlanningResult;
    
    // Filter out pre-installed dependencies
    plan = filterPreInstalledDependencies(plan, context);
    
    log(context, `Plan: ${plan.files.length} file(s) to ${intent.intent}`);
    emit(onEvent, { type: 'plan_ready', agent: agentName, data: plan });
    
    return plan;
  } catch (error) {
    log(context, `Error: ${error}`);
    throw error;
  }
}

/**
 * Filter out pre-installed dependencies from the plan
 */
function filterPreInstalledDependencies(plan: PlanningResult, context: AgentContext): PlanningResult {
  if (!plan.dependencies?.length) {
    return plan;
  }
  
  const originalDeps = [...plan.dependencies];
  plan.dependencies = plan.dependencies.filter(
    dep => !PRE_INSTALLED_DEPENDENCIES.some(preInstalled => 
      dep === preInstalled || dep.startsWith(preInstalled + '@')
    )
  );
  
  const filtered = originalDeps.filter(d => !plan.dependencies!.includes(d));
  if (filtered.length > 0) {
    log(context, `Filtered pre-installed dependencies: ${filtered.join(', ')}`);
  }
  
  return plan;
}

/**
 * Apply fallback fixes for edge cases where planning returns no files
 */
export function applyPlanningFallbacks(
  plan: PlanningResult,
  intent: IntentClassification,
  context: AgentContext,
  userPrompt: string
): PlanningResult {
  // Detect error types from prompt
  const isModuleError = userPrompt.toLowerCase().includes('module not found') || 
                        userPrompt.toLowerCase().includes("can't resolve") ||
                        userPrompt.toLowerCase().includes('is not exported from') ||
                        userPrompt.toLowerCase().includes('cannot find module');
  
  const isRadixImportError = isModuleError && userPrompt.toLowerCase().includes('@radix-ui');
  
  // Handle edge case: Fix intent with dependencies but no files
  if (intent.intent === 'fix' && plan.files.length === 0 && (plan.dependencies?.length || 0) > 0) {
    log(context, `Fix has dependencies but no files - adding file that needs the dependency`);
    
    const errorFile = intent.fixScope?.errorFile;
    const targetFile = errorFile 
      ? (errorFile.startsWith('/') ? errorFile.slice(1) : errorFile)
      : 'app/page.tsx';
    
    plan = {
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
    
    log(context, `Added ${targetFile} to plan for dependency fix`);
  }
  
  // Handle Radix UI import error - need to fix imports to use shadcn wrappers
  if (intent.intent === 'fix' && plan.files.length === 0 && isRadixImportError) {
    log(context, `Radix UI import error - need to fix imports to use @/components/ui/*`);
    
    const radixMatch = userPrompt.match(/@radix-ui\/react-([a-z\-]+)/i);
    const radixComponent = radixMatch ? radixMatch[1] : null;
    
    const errorFile = intent.fixScope?.errorFile;
    let targetFile = 'app/page.tsx';
    
    if (errorFile) {
      targetFile = errorFile.startsWith('/') ? errorFile.slice(1) : errorFile;
    } else if (radixComponent && context.existingCode?.files) {
      const fileWithImport = context.existingCode.files.find(f => 
        f.content.includes(`@radix-ui/react-${radixComponent}`)
      );
      if (fileWithImport) {
        targetFile = fileWithImport.path;
      }
    }
    
    plan = {
      ...plan,
      files: [{
        path: targetFile,
        operation: 'update' as const,
        reason: `Fix Radix UI import - change from @radix-ui/react-${radixComponent || 'xxx'} to @/components/ui/${radixComponent || 'component'}`,
        updateSections: [{
          description: `Replace direct @radix-ui imports with shadcn component imports from @/components/ui/*. The shadcn wrappers are already available.`,
        }],
      }],
    };
    
    log(context, `Added ${targetFile} to fix Radix import (use shadcn wrapper instead)`);
  }
  
  // Handle other module errors (not Radix) with no dependencies
  if (intent.intent === 'fix' && plan.files.length === 0 && (plan.dependencies?.length || 0) === 0 && isModuleError && !isRadixImportError) {
    log(context, `Non-Radix module error detected but no dependencies - extracting from error`);
    
    const moduleMatch = userPrompt.match(/(?:can't resolve|module not found|cannot find module)[:\s]*['"]?(@?[a-zA-Z0-9\-\/]+)['"]?/i);
    if (moduleMatch) {
      const missingModule = moduleMatch[1];
      log(context, `Extracted missing module: ${missingModule}`);
      
      plan = {
        ...plan,
        dependencies: [...(plan.dependencies || []), missingModule],
      };
      
      const errorFile = intent.fixScope?.errorFile;
      let targetFile = 'app/page.tsx';
      
      if (errorFile) {
        targetFile = errorFile.startsWith('/') ? errorFile.slice(1) : errorFile;
      } else {
        const fileWithImport = context.existingCode?.files?.find(f => 
          f.content.includes(`from '${missingModule}'`) || 
          f.content.includes(`from "${missingModule}"`)
        );
        if (fileWithImport) {
          targetFile = fileWithImport.path;
        }
      }
      
      plan = {
        ...plan,
        files: [{
          path: targetFile,
          operation: 'update' as const,
          reason: `Regenerate file after adding missing dependency: ${missingModule}`,
          updateSections: [{
            description: `Regenerate to properly use ${missingModule} now that it is installed`,
          }],
        }],
      };
      
      log(context, `Auto-added dependency ${missingModule} and file ${targetFile}`);
    }
  }
  
  // Last resort: Fix intent with no files and no dependencies
  if (intent.intent === 'fix' && plan.files.length === 0 && (plan.dependencies?.length || 0) === 0) {
    log(context, `WARNING: Fix intent but no files or dependencies in plan - checking error context`);
    
    const errorFile = intent.fixScope?.errorFile;
    if (errorFile && context.existingCode?.files?.some(f => f.path === errorFile || f.path.endsWith(errorFile))) {
      const matchingFile = context.existingCode.files.find(f => f.path === errorFile || f.path.endsWith(errorFile));
      if (matchingFile) {
        plan = {
          ...plan,
          files: [{
            path: matchingFile.path,
            operation: 'update' as const,
            reason: `Fix error in this file: ${intent.fixScope?.errorDescription || 'Unknown error'}`,
            updateSections: [{
              description: intent.fixScope?.errorDescription || 'Fix the error',
            }],
          }],
        };
        log(context, `Added ${matchingFile.path} to plan based on error context`);
      }
    } else if (context.existingCode?.files?.length) {
      log(context, `No matching file found, defaulting to app/page.tsx`);
      plan = {
        ...plan,
        files: [{
          path: 'app/page.tsx',
          operation: 'update' as const,
          reason: `Fix error: ${intent.fixScope?.errorDescription || 'Error detected in preview'}`,
          updateSections: [{
            description: intent.fixScope?.errorDescription || 'Fix the error that was detected',
          }],
        }],
      };
    }
  }
  
  return plan;
}

