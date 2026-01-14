/**
 * Stream Generation Controller
 * 
 * Handles POST /api/generations/stream
 * Main endpoint for creating generations with SSE streaming
 */

import type { Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import {
  generationRepository,
  dataSourceService,
  chatService,
  type GenerationRow,
} from '../../services/generations';
import { orchestrate, type OrchestratorResult } from '../../services/agents/orchestrator';
import type { DataSource, GeneratedCode, GeneratedFile } from '../../types';
import type { PlanningResult } from '../../services/agents/types';
import { logger } from '../../lib/logger';

const log = logger.child({ scope: 'stream-controller' });

interface StreamRequestBody {
  projectId: string;
  prompt: string;
  parameterValues?: Record<string, Record<string, string>>;
}

/**
 * Stream generation with SSE
 * POST /api/generations/stream
 */
export async function streamGeneration(c: Context) {
  const body = await c.req.json<StreamRequestBody>();

  // ========================================================================
  // Step 1: Load project and validate
  // ========================================================================
  const project = await generationRepository.getProject(body.projectId);
  if (!project) {
    return c.json({ error: 'Project not found' }, 404);
  }

  // ========================================================================
  // Step 2: Load data sources from project configuration
  // Data sources are managed at the PROJECT level, not per-request
  // ========================================================================
  const projectDataSourceIds = project.selected_data_sources || [];
  let dataSources: DataSource[] = [];

  if (projectDataSourceIds.length > 0) {
    try {
      dataSources = await dataSourceService.loadDataSources(projectDataSourceIds);
      log.info({ count: dataSources.length }, 'Using data sources from project');
    } catch (error) {
      return c.json({ error: 'Failed to load data sources' }, 500);
    }
  } else {
    log.info('No data sources configured (building static UI)');
  }

  // ========================================================================
  // Step 3: Check for incomplete/failed generation to potentially reuse
  // ========================================================================
  const incompleteGeneration = await generationRepository.getIncompleteGeneration(body.projectId);
  const incompleteFiles = (incompleteGeneration?.generated_code as GeneratedCode)?.files || [];
  const incompletePlan = (incompleteGeneration?.metadata as Record<string, unknown>)?.plan as PlanningResult | undefined;

  // ========================================================================
  // Step 4: Get existing code for context
  // ========================================================================
  const previousGeneration = await generationRepository.getLatestCompletedGeneration(body.projectId);
  const existingCode = previousGeneration?.generated_code as GeneratedCode | undefined;

  // ========================================================================
  // Step 5: Get chat history for context
  // TODO: Consider summarizing long chat histories before sending to LLM
  // to reduce token usage and improve context quality. Options:
  // - Summarize after N messages
  // - Use a separate summarization LLM call
  // - Keep only key decision points and user requirements
  // ========================================================================
  const chatHistory = await chatService.getChatHistory(body.projectId, 10);

  // ========================================================================
  // Step 6: Determine generation ID and version
  // 
  // VERSION POLICY:
  // - New version only for successful CREATE or UPDATE operations
  // - FIX/RETRY operations update the CURRENT version (no increment)
  // - Resume continues the same version
  // 
  // This is determined by checking:
  // 1. If there's an incomplete/failed generation → reuse that version
  // 2. If there's a completed generation and user says fix/retry → update same version
  // 3. Otherwise → create new version
  // ========================================================================
  let generationId: string;
  let currentVersion: number;

  // Check if we should reuse an existing generation:
  // 1. Resume incomplete generation (has partial files)
  // 2. Retry failed generation (status = failed)
  // 3. Continue pending generation (waiting for user input)
  const canReuseGeneration = incompleteGeneration && (
    incompleteFiles.length > 0 || // Has partial progress
    incompleteGeneration.status === 'failed' || // Previous attempt failed
    incompleteGeneration.status === 'pending' // Waiting for input
  );

  if (canReuseGeneration) {
    // Reuse the existing generation - don't increment version
    generationId = incompleteGeneration.id;
    currentVersion = incompleteGeneration.version;
    
    const reason = incompleteFiles.length > 0 
      ? `resuming with ${incompleteFiles.length} files`
      : `retrying (was ${incompleteGeneration.status})`;
    log.info({ version: currentVersion, reason }, 'REUSING generation');
    
    await generationRepository.updateGenerationStatus(generationId, 'generating');
  } else {
    // Create new generation with new version
    // This happens for:
    // - First generation (no previous)
    // - New CREATE/UPDATE after successful completion
    currentVersion = await generationRepository.getNextVersion(body.projectId);
    log.info({ version: currentVersion }, 'Starting NEW generation');

    const newGeneration = await generationRepository.createGeneration({
      projectId: body.projectId,
      version: currentVersion,
      prompt: body.prompt,
      dataSourceIds: projectDataSourceIds, // Store for tracking
    });
    generationId = newGeneration.id;
  }

  // ========================================================================
  // Step 7: Stream the response
  // ========================================================================
  return streamSSE(c, async (stream) => {
    try {
      // Send init event
      await stream.writeSSE({
        event: 'init',
        data: JSON.stringify({ generationId, version: currentVersion }),
      });

      // Run the orchestrator
      const result = await orchestrate({
        projectId: body.projectId,
        prompt: body.prompt,
        dataSources,
        existingCode,
        chatHistory,
        designSystem: project.design_system as 'shadcn' | 'custom',
        parameterValues: body.parameterValues,
        // Pass partial progress if resuming with existing files
        partialProgress: canReuseGeneration && incompleteFiles.length > 0
          ? {
              plan: incompletePlan,
              generatedFiles: incompleteFiles,
            }
          : undefined,
        generationId,
        onEvent: async (event) => {
          // Map orchestrator events to SSE events
          await stream.writeSSE({
            event: mapEventType(event.type),
            data: JSON.stringify({
              agent: event.agent,
              ...((event.data as Record<string, unknown>) || {}),
            }),
          });
        },
        onFileGenerated: async (file, allFiles) => {
          // Persist file incrementally
          try {
            await generationRepository.addFileToGeneration(generationId, file);
          } catch (err) {
            log.error({ err, path: file.path }, 'Failed to persist file');
          }
        },
      });

      // Handle result
      log.info({
        success: result.success,
        hasInterrupt: !!result.interrupt,
        hasError: !!result.error,
        filesCount: result.generatedCode?.files?.length ?? 'N/A',
      }, 'Orchestrator returned');
      
      await handleOrchestratorResult(stream, result, generationId, body.projectId, currentVersion);

    } catch (error) {
      log.error({ err: error }, 'Stream error');
      await stream.writeSSE({
        event: 'error',
        data: JSON.stringify({
          message: error instanceof Error ? error.message : 'Generation failed',
        }),
      });

      // Update generation status
      await generationRepository.updateGenerationStatus(generationId, 'failed');
    }
  });
}

/**
 * Map orchestrator event types to SSE event names
 */
function mapEventType(type: string): string {
  const mapping: Record<string, string> = {
    agent_start: 'agent_start',
    agent_thinking: 'thinking',
    agent_complete: 'agent_complete',
    agent_error: 'error',
    plan_ready: 'plan',
    file_start: 'file_start',
    file_complete: 'file_complete',
    interrupt: 'interrupted',
    done: 'complete',
  };
  return mapping[type] || type;
}

/**
 * Handle the orchestrator result and send appropriate SSE events
 */
async function handleOrchestratorResult(
  stream: { writeSSE: (data: { event: string; data: string }) => Promise<void> },
  result: OrchestratorResult,
  generationId: string,
  projectId: string,
  version: number
) {
  try {
    if (result.interrupt) {
      // Handle interrupt (needs user input)
      log.info({ type: result.interrupt.type, questions: result.interrupt.questions?.length || 0 }, 'Interrupt');
      await stream.writeSSE({
        event: 'interrupted',
        data: JSON.stringify({
          generationId,
          version,
          message: result.interrupt.message || 'Additional information required',
          interrupt: {
            type: result.interrupt.type,
            message: result.interrupt.message,
            questions: result.interrupt.questions || [],
            issues: [], // For compatibility with frontend types
          },
        }),
      });

      await generationRepository.updateGenerationStatus(generationId, 'pending');
      return;
    }

    if (!result.success) {
      // Handle failure
      log.info({ error: result.error }, 'Generation failed');
      await stream.writeSSE({
        event: 'error',
        data: JSON.stringify({ message: result.error || 'Generation failed' }),
      });

      await generationRepository.updateGenerationStatus(generationId, 'failed');
      return;
    }

    // Handle success - validate the result
    if (!result.generatedCode) {
      log.error('BUG: success=true but generatedCode is missing');
      await stream.writeSSE({
        event: 'error',
        data: JSON.stringify({ message: 'Generation completed but no code was produced' }),
      });
      await generationRepository.updateGenerationStatus(generationId, 'failed');
      return;
    }

    // Validate generated code structure
    const files = result.generatedCode.files || [];
    if (files.length === 0) {
      log.error('BUG: generatedCode.files is empty');
      await stream.writeSSE({
        event: 'error',
        data: JSON.stringify({ message: 'Generation completed but no files were produced' }),
      });
      await generationRepository.updateGenerationStatus(generationId, 'failed');
      return;
    }

    // Ensure proper structure for database
    const safeGeneratedCode: GeneratedCode = {
      files: files,
      dependencies: result.generatedCode.dependencies || {},
      devDependencies: result.generatedCode.devDependencies || {},
    };

    log.info({ count: files.length }, 'Saving files to database');
    
    let updatedGeneration: GenerationRow;
    try {
      updatedGeneration = await generationRepository.updateGenerationCode(
        generationId,
        safeGeneratedCode,
        'completed'
      );
      log.debug('Database updated successfully');
    } catch (dbError) {
      log.error({ err: dbError }, 'Database update failed');
      await stream.writeSSE({
        event: 'error',
        data: JSON.stringify({ 
          message: `Failed to save generation: ${dbError instanceof Error ? dbError.message : 'Unknown database error'}` 
        }),
      });
      await generationRepository.updateGenerationStatus(generationId, 'failed');
      return;
    }

    // Build operation summary for the frontend
    const operationSummary = buildOperationSummary(result, files);
    
    // Send done event
    log.debug('Sending done event');
    try {
      await stream.writeSSE({
        event: 'done',
        data: JSON.stringify({
          generation: generationRepository.formatGeneration(updatedGeneration),
          operationSummary,
        }),
      });
      log.info({ version, filesCount: files.length, intent: result.intent.intent }, 'Done event sent');
    } catch (sseError) {
      // SSE write failed - client may have disconnected
      log.error({ err: sseError }, 'Failed to send done event (client disconnected?)');
      // Don't update status - generation was successful even if we couldn't notify client
    }
    
  } catch (error) {
    // Catch-all for any unexpected errors
    log.error({ err: error }, 'Unexpected error in handleOrchestratorResult');
    try {
      await stream.writeSSE({
        event: 'error',
        data: JSON.stringify({ 
          message: `Unexpected error: ${error instanceof Error ? error.message : 'Unknown error'}` 
        }),
      });
      await generationRepository.updateGenerationStatus(generationId, 'failed');
    } catch {
      log.error('Failed to send error event to client');
    }
  }
}

/**
 * Build a user-friendly operation summary based on what the agent did
 */
function buildOperationSummary(
  result: OrchestratorResult,
  files: GeneratedFile[]
): {
  intent: string;
  message: string;
  filesCreated: string[];
  filesUpdated: string[];
  fileCount: number;
} {
  const intent = result.intent.intent;
  const filesCreated: string[] = [];
  const filesUpdated: string[] = [];
  
  // Categorize files by operation (if available in file metadata)
  for (const file of files) {
    // Check if file has operation metadata (from the generation agent)
    const operation = (file as { operation?: string }).operation;
    if (operation === 'update') {
      filesUpdated.push(file.path);
    } else {
      filesCreated.push(file.path);
    }
  }
  
  // Build appropriate message based on intent
  let message: string;
  switch (intent) {
    case 'fix':
      if (filesUpdated.length === 1) {
        message = `🔧 Fixed ${filesUpdated[0]}`;
      } else if (filesUpdated.length > 1) {
        message = `🔧 Fixed ${filesUpdated.length} files: ${filesUpdated.join(', ')}`;
      } else if (filesCreated.length === 1) {
        message = `🔧 Created missing file: ${filesCreated[0]}`;
      } else {
        message = `🔧 Applied ${files.length} fix${files.length > 1 ? 'es' : ''}`;
      }
      break;
      
    case 'update':
      if (filesUpdated.length === 1) {
        message = `✏️ Updated ${filesUpdated[0]}`;
      } else if (filesUpdated.length > 0) {
        message = `✏️ Updated ${filesUpdated.length} files`;
      } else {
        message = `✏️ Made ${files.length} update${files.length > 1 ? 's' : ''}`;
      }
      break;
      
    case 'create':
    default:
      if (files.length === 1) {
        message = `✨ Created ${files[0].path}`;
      } else {
        message = `✨ Generated ${files.length} files for your UI`;
      }
      break;
  }
  
  // Add context about what was done
  if (result.intent.fixScope?.errorFile) {
    message += ` (error in ${result.intent.fixScope.errorFile})`;
  }
  
  return {
    intent,
    message,
    filesCreated,
    filesUpdated,
    fileCount: files.length,
  };
}
