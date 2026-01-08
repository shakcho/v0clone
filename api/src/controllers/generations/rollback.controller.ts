/**
 * Rollback Generation Controller
 * 
 * Handles POST /api/generations/:id/rollback
 * Creates a new version that copies an older version
 */

import type { Context } from 'hono';
import { generationRepository } from '../../services/generations';

/**
 * Rollback to a previous generation version
 * POST /api/generations/:id/rollback
 */
export async function rollbackGeneration(c: Context) {
  const id = c.req.param('id');

  // ========================================================================
  // Step 1: Get target generation to rollback to
  // ========================================================================
  const targetGen = await generationRepository.getGeneration(id);
  if (!targetGen) {
    return c.json({ error: 'Generation not found' }, 404);
  }

  if (targetGen.status !== 'completed') {
    return c.json({ error: 'Can only rollback to completed generations' }, 400);
  }

  // ========================================================================
  // Step 2: Create a new version with the same code
  // ========================================================================
  const nextVersion = await generationRepository.getNextVersion(targetGen.project_id);

  const newGeneration = await generationRepository.createGeneration({
    projectId: targetGen.project_id,
    version: nextVersion,
    prompt: `Rollback to version ${targetGen.version}`,
    dataSourceIds: targetGen.data_source_ids || [],
    status: 'generating',
  });

  // ========================================================================
  // Step 3: Copy the code from the target generation
  // ========================================================================
  const completedGeneration = await generationRepository.updateGenerationCode(
    newGeneration.id,
    targetGen.generated_code,
    'completed'
  );

  return c.json({
    generation: generationRepository.formatGeneration(completedGeneration),
  }, 201);
}

