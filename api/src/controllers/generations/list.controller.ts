/**
 * List Generation Controller
 * 
 * Handles GET /api/generations
 * Handles GET /api/generations/:id
 * Handles GET /api/generations/latest
 */

import type { Context } from 'hono';
import {
  generationRepository,
} from '../../services/generations';

/**
 * List all generations for a project
 * GET /api/generations?projectId=xxx
 */
export async function listGenerations(c: Context) {
  const projectId = c.req.query('projectId');

  if (!projectId) {
    return c.json({ error: 'projectId is required' }, 400);
  }

  try {
    const generations = await generationRepository.listGenerations(projectId);
    return c.json({
      generations: generations.map(generationRepository.formatGeneration),
    });
  } catch (error) {
    console.error('Error listing generations:', error);
    return c.json(
      { error: error instanceof Error ? error.message : 'Failed to list generations' },
      500
    );
  }
}

/**
 * Get a specific generation
 * GET /api/generations/:id
 */
export async function getGeneration(c: Context) {
  const id = c.req.param('id');

  try {
    const generation = await generationRepository.getGeneration(id);

    if (!generation) {
      return c.json({ error: 'Generation not found' }, 404);
    }

    return c.json({
      generation: generationRepository.formatGeneration(generation),
    });
  } catch (error) {
    console.error('Error getting generation:', error);
    return c.json(
      { error: error instanceof Error ? error.message : 'Failed to get generation' },
      500
    );
  }
}

/**
 * Get the latest generation for a project
 * GET /api/generations/latest?projectId=xxx
 */
export async function getLatestGeneration(c: Context) {
  const projectId = c.req.query('projectId');

  if (!projectId) {
    return c.json({ error: 'projectId is required' }, 400);
  }

  try {
    const generation = await generationRepository.getLatestCompletedGeneration(projectId);

    if (!generation) {
      return c.json({ error: 'No generations found' }, 404);
    }

    return c.json({
      generation: generationRepository.formatGeneration(generation),
    });
  } catch (error) {
    console.error('Error getting latest generation:', error);
    return c.json(
      { error: error instanceof Error ? error.message : 'Failed to get latest generation' },
      500
    );
  }
}

