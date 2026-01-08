/**
 * Generations Routes
 * 
 * Clean, thin route definitions that delegate to controllers.
 * 
 * Main endpoints:
 * - GET /           - List generations for a project
 * - GET /latest     - Get latest completed generation
 * - GET /:id        - Get a specific generation
 * - GET /:id/download - Download generation as zip file
 * - POST /stream    - Create/update/fix via streaming (main endpoint)
 * - POST /:id/rollback - Revert to a previous version
 */

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import {
  listGenerations,
  getGeneration,
  getLatestGeneration,
  streamGeneration,
  rollbackGeneration,
  downloadGeneration,
} from '../controllers/generations';

const generations = new Hono();

// ============================================================================
// Validation Schemas
// ============================================================================

const streamSchema = z.object({
  projectId: z.string().uuid(),
  prompt: z.string().min(1),
  // NOTE: dataSourceIds NOT sent from UI - fetched from project configuration
  // parameterValues for resolving dynamic API parameters (from previous interrupt)
  parameterValues: z.record(z.string(), z.record(z.string(), z.string())).optional(),
});

// ============================================================================
// Read Endpoints
// ============================================================================

// List all generations for a project
generations.get('/', listGenerations);

// Get latest completed generation for a project
generations.get('/latest', getLatestGeneration);

// Download generation as a zip file (must be before /:id to match correctly)
generations.get('/:id/download', downloadGeneration);

// Get a specific generation by ID
generations.get('/:id', getGeneration);

// ============================================================================
// Write Endpoints
// ============================================================================

// Main generation endpoint - handles CREATE, UPDATE, and FIX intents via streaming
// The orchestrator's intent agent determines what to do based on:
// - Chat history context
// - Existing code presence
// - User prompt content
generations.post('/stream', zValidator('json', streamSchema), streamGeneration);

// Rollback to a previous generation version
generations.post('/:id/rollback', rollbackGeneration);

export default generations;
