/**
 * File Generation Agent
 * 
 * Generates individual code files based on the planning agent's output.
 * Uses a faster model for quick file generation.
 */

import { anthropic } from '@ai-sdk/anthropic';
import { generateText } from 'ai';
import type { 
  AgentContext, 
  AgentEventCallback,
  FilePlan,
  FileGenerationResult,
  GeneratedFile,
} from './types';
import { FILE_GEN_MODEL } from './constants';
import { 
  buildFileGenerationSystemPrompt, 
  buildFileGenerationUserMessage,
  cleanGeneratedCode,
} from './prompts';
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
  console.log(`[FileGenerationAgent] ${message}`);
}

/**
 * Determine the file type based on the file path
 */
export function getFileType(path: string): 'component' | 'page' | 'layout' | 'lib' | 'config' | 'style' {
  if (path.endsWith('layout.tsx') || path.endsWith('layout.ts')) {
    return 'layout';
  }
  if (path.startsWith('app/') && (path.endsWith('page.tsx') || path.endsWith('page.ts'))) {
    return 'page';
  }
  if (path.startsWith('lib/') || path.includes('/lib/')) {
    return 'lib';
  }
  if (path.endsWith('.css') || path.includes('globals.css')) {
    return 'style';
  }
  if (path.endsWith('.config.js') || path.endsWith('.config.ts') || path.endsWith('.json')) {
    return 'config';
  }
  if (path.startsWith('components/') || path.includes('/components/')) {
    return 'component';
  }
  return 'component';
}

// ============================================================================
// File Generation Agent
// ============================================================================

export interface FileGenerationOptions {
  context: AgentContext;
  filePlan: FilePlan;
  generatedFiles: GeneratedFile[];
  allPlannedFiles: FilePlan[];
  onEvent?: AgentEventCallback;
}

/**
 * Generate a single file based on the plan
 */
export async function generateFile(options: FileGenerationOptions): Promise<FileGenerationResult> {
  const { context, filePlan, generatedFiles, allPlannedFiles, onEvent } = options;
  const agentName = 'FileGenerationAgent';
  
  log(context, `${filePlan.operation.toUpperCase()} ${filePlan.path}`);
  emit(onEvent, { type: 'file_start', agent: agentName, data: { path: filePlan.path } });
  
  // Get existing file content if updating
  const existingFile = context.existingCode?.files?.find(f => f.path === filePlan.path);
  const existingContent = existingFile?.content;
  
  // Get already generated files for context (truncated)
  const previousFiles = generatedFiles.map(f => ({
    path: f.path,
    content: f.content.slice(0, 500) + (f.content.length > 500 ? '\n// ... more ...' : ''),
  }));
  
  const systemPrompt = buildFileGenerationSystemPrompt(filePlan, existingContent);
  const userMessage = buildFileGenerationUserMessage(
    context.userPrompt,
    filePlan.path,
    allPlannedFiles,
    previousFiles
  );

  try {
    const startTime = Date.now();
    
    // Log the prompt (async, don't block) - only log for first few files to save space
    if (generatedFiles.length < 3) {
      logAgentPrompt({
        projectId: context.projectId,
        agentName: `${agentName}:${filePlan.path}`,
        systemPrompt,
        userPrompt: userMessage,
      }).catch(() => {});
    }
    
    const result = await generateText({
      model: anthropic(FILE_GEN_MODEL),
      system: systemPrompt,
      prompt: userMessage,
      temperature: 0.3,
    });
    
    const durationMs = Date.now() - startTime;
    const elapsed = (durationMs / 1000).toFixed(1);
    
    // Clean up the response
    const content = cleanGeneratedCode(result.text);
    
    // Log the response (async, don't block)
    logAgentResponse({
      projectId: context.projectId,
      agentName: `${agentName}:${filePlan.path}`,
      response: content,
      durationMs,
    }).catch(() => {});
    
    log(context, `Generated ${filePlan.path} in ${elapsed}s (${content.length} chars)`);
    emit(onEvent, { type: 'file_complete', agent: agentName, data: { path: filePlan.path, size: content.length } });
    
    return {
      path: filePlan.path,
      content,
      operation: filePlan.operation === 'delete' ? 'update' : filePlan.operation,
      success: true,
    };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    log(context, `Error generating ${filePlan.path}: ${errorMsg}`);
    emit(onEvent, { type: 'agent_error', agent: agentName, data: { path: filePlan.path, error: errorMsg } });
    
    return {
      path: filePlan.path,
      content: '',
      operation: filePlan.operation === 'delete' ? 'update' : filePlan.operation,
      success: false,
      error: errorMsg,
    };
  }
}

/**
 * Generate multiple files based on the plan
 */
export async function generateFiles(
  context: AgentContext,
  filePlans: FilePlan[],
  onEvent?: AgentEventCallback,
  onFileGenerated?: (file: GeneratedFile, allFiles: GeneratedFile[]) => Promise<void>,
  existingGeneratedFiles?: GeneratedFile[]
): Promise<GeneratedFile[]> {
  emit(onEvent, { type: 'agent_start', agent: 'CodeGenerationAgent' });
  
  // Start with any previously generated files (for resume)
  const generatedFiles: GeneratedFile[] = existingGeneratedFiles || [];
  const alreadyGeneratedPaths = new Set(generatedFiles.map(f => f.path));
  
  if (generatedFiles.length > 0) {
    console.log(`[CodeGenerationAgent] Resuming with ${generatedFiles.length} previously generated files`);
  }
  
  // Sort files by dependencies (files with no deps first)
  const sortedFiles = [...filePlans].sort((a, b) => {
    const aDeps = a.dependencies?.length || 0;
    const bDeps = b.dependencies?.length || 0;
    return aDeps - bDeps;
  });
  
  // Generate each file
  for (const filePlan of sortedFiles) {
    if (filePlan.operation === 'delete') {
      continue;
    }
    
    // Skip already generated files (for resume)
    if (alreadyGeneratedPaths.has(filePlan.path)) {
      console.log(`[CodeGenerationAgent] Skipping ${filePlan.path} (already generated)`);
      continue;
    }
    
    const result = await generateFile({
      context,
      filePlan,
      generatedFiles,
      allPlannedFiles: filePlans,
      onEvent,
    });
    
    if (result.success) {
      const newFile: GeneratedFile = {
        path: result.path,
        content: result.content,
        type: getFileType(result.path),
      };
      generatedFiles.push(newFile);
      
      // Persist file immediately if callback provided
      if (onFileGenerated) {
        try {
          await onFileGenerated(newFile, generatedFiles);
        } catch (err) {
          console.log(`[CodeGenerationAgent] Failed to persist ${result.path}: ${err}`);
        }
      }
    }
  }
  
  emit(onEvent, { type: 'agent_complete', agent: 'CodeGenerationAgent', data: { filesGenerated: generatedFiles.length } });
  
  return generatedFiles;
}

