/**
 * Single File Generator
 * 
 * Generates a single file based on the plan.
 */

import { anthropic } from '@ai-sdk/anthropic';
import { generateText, stepCountIs } from 'ai';
import type { FileGenerationResult } from '../types';
import type { FileGenerationOptions } from './types';
import { FILE_GEN_MODEL } from '../constants';
import {
  buildFileGenerationSystemPrompt,
  buildFileGenerationUserMessage,
  cleanGeneratedCode,
} from '../prompts';
import { logAgentPrompt, logAgentResponse } from '../agent-logger';
import { createFileGenerationTools, FILE_GENERATION_TOOLS_PROMPT, normalizePath } from '../tools';
import { emit, log } from './event-emitter';
import { generateUnifiedDiff, formatDiff, type FileDiff } from './diff-utils';

const AGENT_NAME = 'FileGenerationAgent';
const MAX_FILES_TO_LOG = 3;

/**
 * Generate a single file based on the plan
 */
export async function generateFile(options: FileGenerationOptions): Promise<FileGenerationResult> {
  const { context, filePlan, generatedFiles, allPlannedFiles, onEvent, dataSourcePrompt } = options;
  
  log(`${filePlan.operation.toUpperCase()} ${filePlan.path}`);
  emit(onEvent, { type: 'file_start', agent: AGENT_NAME, data: { path: filePlan.path } });
  
  const existingContent = getExistingContent(context, filePlan.path);
  // Pass full content of previously generated files (not truncated)
  const previousFiles = generatedFiles.map(f => ({ path: f.path, content: f.content }));
  // Get all existing files for context
  const existingFiles = context.existingCode?.files?.map(f => ({ path: f.path, content: f.content }));
  
  const systemPrompt = buildFileGenerationSystemPrompt(filePlan, existingContent);
  const userMessage = buildFileGenerationUserMessage(
    context.userPrompt,
    filePlan.path,
    allPlannedFiles,
    previousFiles,
    existingFiles,
    dataSourcePrompt
  );

  try {
    const result = await executeLLMGeneration(
      context.projectId,
      filePlan.path,
      systemPrompt,
      userMessage,
      generatedFiles.length,
      existingContent,
      filePlan.operation === 'update',
      existingFiles
    );

    emit(onEvent, { type: 'file_complete', agent: AGENT_NAME, data: { path: filePlan.path, size: result.content.length } });

    return result;
  } catch (error) {
    return handleGenerationError(error, filePlan, onEvent);
  }
}

/**
 * Get existing file content if updating
 */
function getExistingContent(
  context: FileGenerationOptions['context'],
  path: string
): string | undefined {
  const normalizedPath = normalizePath(path);
  const existingFile = context.existingCode?.files?.find(f => 
    normalizePath(f.path) === normalizedPath
  );
  return existingFile?.content;
}

// normalizePath is imported from tools/types via tools/index

/**
 * Execute the LLM call for file generation
 */
async function executeLLMGeneration(
  projectId: string,
  filePath: string,
  systemPrompt: string,
  userMessage: string,
  fileIndex: number,
  existingContent?: string,
  isUpdate: boolean = false,
  allExistingFiles?: Array<{ path: string; content: string }>
): Promise<FileGenerationResult> {
  const startTime = Date.now();

  // Only log for first few files to save space
  if (fileIndex < MAX_FILES_TO_LOG) {
    logAgentPrompt({
      projectId,
      agentName: `${AGENT_NAME}:${filePath}`,
      systemPrompt,
      userPrompt: userMessage,
    }).catch(() => {});
  }

  // For UPDATE operations with existing content, use tools to enable file reading
  // and diff generation
  if (isUpdate && existingContent) {
    log(`Using tool-based diff generation for ${filePath}`);

    // Create tools from registry
    const tools = createFileGenerationTools({
      files: allExistingFiles || [],
      currentFilePath: filePath,
      currentFileContent: existingContent,
      agentName: AGENT_NAME,
    });

    let result;
    try {
      result = await generateText({
        model: anthropic(FILE_GEN_MODEL),
        system: systemPrompt + FILE_GENERATION_TOOLS_PROMPT,
        prompt: userMessage,
        temperature: 0.3,
        tools,
        stopWhen: stepCountIs(5),
      });
    } catch (toolError) {
      throw toolError; // Re-throw to be caught by outer handler
    }


    const durationMs = Date.now() - startTime;
    
    // When using tools, result.text contains ALL steps concatenated
    // The first step often has "I'll read the file..." and the last step has actual code
    // We need to extract the actual code from the final meaningful step
    let rawText = result.text;
    
    // Check if we have steps and extract the last step's text that looks like code
    if (result.steps && result.steps.length > 0) {
      log(`Multi-step generation: ${result.steps.length} step(s)`);
      
      // Find the last step that has meaningful code content
      for (let i = result.steps.length - 1; i >= 0; i--) {
        const stepText = result.steps[i].text || '';
        // Check if this step contains actual code (not just conversational text)
        if (stepText && !stepText.match(/^(I'll|I will|Let me|First,|Now I'll)/i)) {
          rawText = stepText;
          log(`Using step ${i + 1} text (${stepText.length} chars)`);
          break;
        }
      }
    }
    
    let newContent = cleanGeneratedCode(rawText);
    
    // Validate that we got actual code, not just conversational text
    if (newContent.match(/^(I'll|I will|Let me|First,|Now I'll|Here's|I can)/i) && newContent.length < 200) {
      log(`WARNING: Generated content looks like conversational text, not code: "${newContent.substring(0, 100)}"`);
      // Try to find code in the full result.text
      const fullCleaned = cleanGeneratedCode(result.text);
      if (fullCleaned.length > newContent.length && !fullCleaned.match(/^(I'll|I will|Let me)/i)) {
        newContent = fullCleaned;
        log(`Recovered code from full result.text (${newContent.length} chars)`);
      }
    }

    // If tools were used and we have full new content, generate a diff
    let diff: FileDiff | undefined;
    if (result.toolCalls && result.toolCalls.length > 0) {
      log(`Tools were called: ${result.toolCalls.length} call(s)`);
      
      // Log all tool calls for debugging
      for (const toolCall of result.toolCalls) {
        log(`Tool call summary: ${toolCall.toolName}`);
      }

      // The LLM should have generated the full new content after reading
      // Generate the diff
      try {
        diff = generateUnifiedDiff(filePath, existingContent, newContent, 'Updated via diff generation');
        const diffFormatted = formatDiff(diff);
        log(`Generated diff for ${filePath}:\n${diffFormatted}`);

        // Store the diff in the result (we'll use newContent but track that it's a diff)
      } catch (error) {
        log(`Failed to generate diff: ${error instanceof Error ? error.message : 'Unknown error'}`);
        // Fall back to full content
      }
    }

    logAgentResponse({
      projectId,
      agentName: `${AGENT_NAME}:${filePath}`,
      response: newContent,
      durationMs,
    }).catch(() => {});

    log(`Generated ${filePath} via diff in ${(durationMs / 1000).toFixed(1)}s (${newContent.length} chars, ${diff ? diff.hunks.length + ' hunks' : 'no diff'})`);

    return {
      path: filePath,
      content: newContent,
      operation: 'update',
      success: true,
      diff,
    };
  }

  // CREATE operations - also use tools for project exploration
  log(`Using tool-assisted generation for ${filePath} (CREATE)`);
  
  // Create tools from registry (no current file for CREATE)
  const createTools = createFileGenerationTools({
    files: allExistingFiles || [],
    agentName: AGENT_NAME,
  });

  const result = await generateText({
    model: anthropic(FILE_GEN_MODEL),
    system: systemPrompt + FILE_GENERATION_TOOLS_PROMPT,
    prompt: userMessage,
    temperature: 0.3,
    tools: createTools,
    stopWhen: stepCountIs(5),
  });

  const durationMs = Date.now() - startTime;
  
  // When using tools, result.text contains ALL steps concatenated
  // Extract the actual code from the final meaningful step
  let rawText = result.text;
  
  if (result.steps && result.steps.length > 0) {
    log(`Multi-step generation (CREATE): ${result.steps.length} step(s)`);
    
    // Find the last step that has meaningful code content
    for (let i = result.steps.length - 1; i >= 0; i--) {
      const stepText = result.steps[i].text || '';
      if (stepText && !stepText.match(/^(I'll|I will|Let me|First,|Now I'll)/i)) {
        rawText = stepText;
        log(`Using step ${i + 1} text (${stepText.length} chars)`);
        break;
      }
    }
  }
  
  let content = cleanGeneratedCode(rawText);
  
  // Validate that we got actual code
  if (content.match(/^(I'll|I will|Let me|First,|Now I'll|Here's|I can)/i) && content.length < 200) {
    log(`WARNING: Generated content looks like conversational text: "${content.substring(0, 100)}"`);
    const fullCleaned = cleanGeneratedCode(result.text);
    if (fullCleaned.length > content.length && !fullCleaned.match(/^(I'll|I will|Let me)/i)) {
      content = fullCleaned;
      log(`Recovered code from full result.text (${content.length} chars)`);
    }
  }

  if (result.toolCalls && result.toolCalls.length > 0) {
    log(`Tools were called during CREATE: ${result.toolCalls.length} call(s)`);
    for (const toolCall of result.toolCalls) {
      log(`Tool call summary: ${toolCall.toolName}`);
    }
  }

  logAgentResponse({
    projectId,
    agentName: `${AGENT_NAME}:${filePath}`,
    response: content,
    durationMs,
  }).catch(() => {});

  log(`Generated ${filePath} in ${(durationMs / 1000).toFixed(1)}s (${content.length} chars)`);

  return {
    path: filePath,
    content,
    operation: 'create',
    success: true,
  };
}

/**
 * Handle generation error
 */
function handleGenerationError(
  error: unknown,
  filePlan: FileGenerationOptions['filePlan'],
  onEvent: FileGenerationOptions['onEvent']
): FileGenerationResult {
  const errorMsg = error instanceof Error ? error.message : 'Unknown error';
  const errorStack = error instanceof Error ? error.stack : undefined;
  
  
  log(`Error generating ${filePlan.path}: ${errorMsg}`);
  emit(onEvent, { type: 'agent_error', agent: AGENT_NAME, data: { path: filePlan.path, error: errorMsg } });
  
  return {
    path: filePlan.path,
    content: '',
    operation: filePlan.operation === 'delete' ? 'update' : filePlan.operation,
    success: false,
    error: errorMsg,
  };
}
