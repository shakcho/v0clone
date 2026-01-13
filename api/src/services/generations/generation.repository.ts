/**
 * Generation Repository
 * 
 * Handles all database operations for generations
 */

import { supabase } from '../../db/client';
import { logger } from '../../lib/logger';
import type { GeneratedCode } from '../../types';
import type { GenerationRow, ProjectRow, FormattedGeneration } from './types';

const log = logger.child({ scope: 'generation-repository' });

// ============================================================================
// Read Operations
// ============================================================================

/**
 * Get project by ID with data source configuration
 */
export async function getProject(projectId: string): Promise<ProjectRow | null> {
  const { data, error } = await supabase
    .from('projects')
    .select('id, design_system, selected_data_sources')
    .eq('id', projectId)
    .single();

  if (error) {
    if (error.code === 'PGRST116') return null;
    throw new Error(`Failed to load project: ${error.message}`);
  }

  return data as ProjectRow;
}

/**
 * List generations for a project
 */
export async function listGenerations(projectId: string): Promise<GenerationRow[]> {
  const { data, error } = await supabase
    .from('generations')
    .select('*')
    .eq('project_id', projectId)
    .order('version', { ascending: false });

  if (error) {
    throw new Error(`Failed to list generations: ${error.message}`);
  }

  return (data || []) as GenerationRow[];
}

/**
 * Get a specific generation by ID
 */
export async function getGeneration(generationId: string): Promise<GenerationRow | null> {
  const { data, error } = await supabase
    .from('generations')
    .select('*')
    .eq('id', generationId)
    .single();

  if (error) {
    if (error.code === 'PGRST116') return null;
    throw new Error(`Failed to get generation: ${error.message}`);
  }

  return data as GenerationRow;
}

/**
 * Get the latest completed generation for a project
 */
export async function getLatestCompletedGeneration(
  projectId: string
): Promise<GenerationRow | null> {
  const { data, error } = await supabase
    .from('generations')
    .select('*')
    .eq('project_id', projectId)
    .eq('status', 'completed')
    .order('version', { ascending: false })
    .limit(1)
    .single();

  if (error) {
    if (error.code === 'PGRST116') return null;
    throw new Error(`Failed to get latest generation: ${error.message}`);
  }

  return data as GenerationRow;
}

/**
 * Get any incomplete generation (for resume functionality)
 */
export async function getIncompleteGeneration(
  projectId: string
): Promise<GenerationRow | null> {
  const { data } = await supabase
    .from('generations')
    .select('*')
    .eq('project_id', projectId)
    .in('status', ['generating', 'pending', 'failed'])
    .order('version', { ascending: false })
    .limit(1)
    .single();

  return data as GenerationRow | null;
}

/**
 * Get the next version number for a project
 */
export async function getNextVersion(projectId: string): Promise<number> {
  const { data } = await supabase
    .from('generations')
    .select('version')
    .eq('project_id', projectId)
    .order('version', { ascending: false })
    .limit(1)
    .single();

  return ((data?.version as number) || 0) + 1;
}

// ============================================================================
// Write Operations
// ============================================================================

/**
 * Create a new generation record
 */
export async function createGeneration(params: {
  projectId: string;
  version: number;
  prompt: string;
  dataSourceIds: string[];
  status?: 'pending' | 'generating';
  metadata?: Record<string, unknown>;
}): Promise<GenerationRow> {
  const { data, error } = await supabase
    .from('generations')
    .insert({
      project_id: params.projectId,
      version: params.version,
      prompt: params.prompt,
      data_source_ids: params.dataSourceIds,
      generated_code: { files: [], dependencies: {}, devDependencies: {} },
      status: params.status || 'generating',
      metadata: params.metadata || {},
    })
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to create generation: ${error.message}`);
  }

  return data as GenerationRow;
}

/**
 * Update generation status
 */
export async function updateGenerationStatus(
  generationId: string,
  status: string
): Promise<void> {
  const { error } = await supabase
    .from('generations')
    .update({ status })
    .eq('id', generationId);

  if (error) {
    throw new Error(`Failed to update generation status: ${error.message}`);
  }
}

/**
 * Update generation with completed code
 */
export async function updateGenerationCode(
  generationId: string,
  generatedCode: GeneratedCode,
  status: 'completed' | 'failed' = 'completed'
): Promise<GenerationRow> {
  const { data, error } = await supabase
    .from('generations')
    .update({ generated_code: generatedCode, status })
    .eq('id', generationId)
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to update generation: ${error.message}`);
  }

  return data as GenerationRow;
}

/**
 * Update generation metadata (for storing plan, etc.)
 */
export async function updateGenerationMetadata(
  generationId: string,
  metadata: Record<string, unknown>
): Promise<void> {
  const { error } = await supabase
    .from('generations')
    .update({ metadata })
    .eq('id', generationId);

  if (error) {
    throw new Error(`Failed to update generation metadata: ${error.message}`);
  }
}

/**
 * Incrementally add a file to the generation
 * 
 * NOTE: This uses a retry mechanism to handle concurrent updates.
 * Files are generated sequentially by the orchestrator, so concurrent
 * writes are unlikely but we handle them gracefully.
 */
export async function addFileToGeneration(
  generationId: string,
  file: { path: string; content: string },
  maxRetries = 3
): Promise<void> {
  let lastError: Error | null = null;
  
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      // Get current files
      const gen = await getGeneration(generationId);
      if (!gen) throw new Error('Generation not found');

      const currentCode = gen.generated_code || { files: [], dependencies: {}, devDependencies: {} };
      const files = [...(currentCode.files || [])]; // Clone array
      
      // Add or update file
      const existingIndex = files.findIndex((f) => f.path === file.path);
      if (existingIndex >= 0) {
        files[existingIndex] = file;
      } else {
        files.push(file);
      }

      // Update
      const { error } = await supabase
        .from('generations')
        .update({ generated_code: { ...currentCode, files } })
        .eq('id', generationId);

      if (error) {
        throw new Error(error.message);
      }
      
      // Success - log and return
      log.debug({ path: file.path, totalFiles: files.length }, 'Persisted file');
      return;
      
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      log.warn({ attempt: attempt + 1, maxRetries, path: file.path, error: lastError.message }, 'Retrying file persistence');
      
      // Wait a bit before retrying (exponential backoff)
      if (attempt < maxRetries - 1) {
        await new Promise(resolve => setTimeout(resolve, 100 * Math.pow(2, attempt)));
      }
    }
  }
  
  throw new Error(`Failed to add file ${file.path} after ${maxRetries} attempts: ${lastError?.message}`);
}

// ============================================================================
// Format Helpers
// ============================================================================

/**
 * Format a generation row for API response
 * Ensures all required fields are present with safe defaults
 */
export function formatGeneration(row: GenerationRow): FormattedGeneration {
  // Ensure generated_code has the right structure
  const generatedCode = row.generated_code || { files: [], dependencies: {}, devDependencies: {} };
  
  // Validate files array
  if (!generatedCode.files) {
    generatedCode.files = [];
  }
  if (!generatedCode.dependencies) {
    generatedCode.dependencies = {};
  }
  if (!generatedCode.devDependencies) {
    generatedCode.devDependencies = {};
  }
  
  return {
    id: row.id,
    projectId: row.project_id,
    version: row.version ?? 1,
    prompt: row.prompt ?? '',
    dataSourceIds: row.data_source_ids || [],
    generatedCode,
    status: row.status ?? 'pending',
    createdAt: row.created_at ?? new Date().toISOString(),
  };
}

