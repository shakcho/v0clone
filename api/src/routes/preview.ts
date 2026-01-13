import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { supabase } from '../db/client';
import type { GeneratedCode } from '../types';
import { logger } from '../lib/logger';
import { 
  startPreview, 
  stopPreview, 
  stopAllPreviews,
  getSession, 
  getAllSessions, 
  getSessionError, 
  clearSessionError, 
  checkRuntimeError,
  getPreviewStats,
} from '../services/preview/docker-preview';

const preview = new Hono();
const log = logger.child({ scope: 'preview-route' });

// Validation schemas
const startPreviewSchema = z.object({
  generationId: z.string().uuid(),
});

const stopPreviewSchema = z.object({
  generationId: z.string().uuid(),
});

// Start preview server
preview.post('/start', zValidator('json', startPreviewSchema), async (c) => {
  const body = c.req.valid('json');

  try {
    // Get generation from database
    const { data: generation, error: genError } = await supabase
      .from('generations')
      .select('*')
      .eq('id', body.generationId)
      .single();

    if (genError) {
      if (genError.code === 'PGRST116') {
        return c.json({ error: 'Generation not found' }, 404);
      }
      return c.json({ error: genError.message }, 500);
    }

    const gen = generation as Record<string, unknown>;
    if (gen.status !== 'completed') {
      return c.json({ error: 'Can only preview completed generations' }, 400);
    }

    const generatedCode = gen.generated_code as GeneratedCode;

    // Start the preview
    const session = await startPreview(body.generationId, generatedCode);

    return c.json({
      session: {
        id: session.id,
        generationId: session.generationId,
        port: session.port,
        status: session.status,
        url: session.url,
      },
    }, 200);
  } catch (error) {
    log.error({ err: error, generationId: body.generationId }, 'Start error');
    return c.json({
      error: `Failed to start preview: ${error instanceof Error ? error.message : 'Unknown error'}`,
    }, 500);
  }
});

// Stop preview server
preview.post('/stop', zValidator('json', stopPreviewSchema), async (c) => {
  const { generationId } = c.req.valid('json');

  try {
    await stopPreview(generationId);
    return c.json({ success: true }, 200);
  } catch (error) {
    log.error({ err: error, generationId }, 'Stop error');
    return c.json({
      error: `Failed to stop preview: ${error instanceof Error ? error.message : 'Unknown error'}`,
    }, 500);
  }
});

// Get preview status (includes error info - checks both build and runtime errors)
preview.get('/status/:generationId', async (c) => {
  try {
    const generationId = c.req.param('generationId');

    const session = await getSession(generationId);
    
    if (!session) {
      // Check if there was a previous session that was stopped
      const { data: stoppedSession } = await supabase
        .from('preview_sessions')
        .select('error_message, stopped_at')
        .eq('generation_id', generationId)
        .eq('status', 'stopped')
        .order('stopped_at', { ascending: false })
        .limit(1)
        .single();
      
      const stoppedData = stoppedSession as { error_message?: string; stopped_at?: string } | null;
      
      return c.json({
        session: {
          id: generationId,
          generationId,
          port: 0,
          status: 'stopped',
          canRestart: true,  // User can restart the preview
          stoppedReason: stoppedData?.error_message || 'Preview was stopped',
        },
        error: null,
      }, 200);
    }

    // Get any existing build error from process output
    let error = getSessionError(generationId);
    
    // If no build error and server is running, check for runtime errors by fetching the page
    if (!error && session.status === 'running' && session.url) {
      error = await checkRuntimeError(generationId);
    }

    return c.json({
      session: {
        id: session.id,
        generationId: session.generationId,
        port: session.port,
        status: session.status,
        url: session.url,
      },
      error: error ? {
        type: error.type,
        message: error.message,
        file: error.file,
        line: error.line,
        stack: error.stack,
        componentStack: error.componentStack,
        details: error.details,
        timestamp: error.timestamp.toISOString(),
      } : null,
    }, 200);
  } catch (error) {
    log.error({ err: error }, 'Status error');
    return c.json({ error: 'Failed to get status' }, 500);
  }
});

// Clear error for a preview
preview.post('/clear-error/:generationId', async (c) => {
  try {
    const generationId = c.req.param('generationId');
    await clearSessionError(generationId);
    return c.json({ success: true }, 200);
  } catch (error) {
    log.error({ err: error }, 'Clear error failed');
    return c.json({ error: 'Failed to clear error' }, 500);
  }
});

// List all active previews
preview.get('/active', async (c) => {
  try {
    const sessions = await getAllSessions();

    return c.json({
      sessions: sessions.map((s: { id: string; generationId: string; port: number; status: string; url?: string }) => ({
        id: s.id,
        generationId: s.generationId,
        port: s.port,
        status: s.status,
        url: s.url,
      })),
    }, 200);
  } catch (error) {
    log.error({ err: error }, 'Active list error');
    return c.json({ error: 'Failed to list sessions' }, 500);
  }
});

// Get preview system stats
preview.get('/stats', async (c) => {
  try {
    const stats = await getPreviewStats();
    return c.json(stats, 200);
  } catch (error) {
    log.error({ err: error }, 'Stats error');
    return c.json({ error: 'Failed to get stats' }, 500);
  }
});

// Stop all previews (admin endpoint)
preview.post('/stop-all', async (c) => {
  try {
    await stopAllPreviews();
    return c.json({ success: true, message: 'All previews stopped' }, 200);
  } catch (error) {
    log.error({ err: error }, 'Stop all error');
    return c.json({
      error: `Failed to stop all previews: ${error instanceof Error ? error.message : 'Unknown error'}`,
    }, 500);
  }
});

export default preview;
