import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { supabase } from '../db/client';
import type { ChatMessage, ChatMessageRole, ChatMessageStatus } from '../types';

const chat = new Hono();

// Validation schemas
const createMessageSchema = z.object({
  projectId: z.string().uuid(),
  generationId: z.string().uuid().optional(),
  role: z.enum(['user', 'assistant', 'system']),
  content: z.string(), // Allow empty content for generating messages
  status: z.enum(['sending', 'generating', 'completed', 'failed', 'pending']).optional(),
  metadata: z.record(z.unknown()).optional(),
});

const updateMessageSchema = z.object({
  content: z.string().min(1).optional(),
  status: z.enum(['sending', 'generating', 'completed', 'failed', 'pending']).optional(),
  generationId: z.string().uuid().optional(),
  metadata: z.record(z.unknown()).optional(),
});

// Helper to format chat message from DB row
function formatChatMessage(row: Record<string, unknown>): ChatMessage {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    generationId: row.generation_id ? String(row.generation_id) : null,
    role: row.role as ChatMessageRole,
    content: String(row.content),
    status: (row.status as ChatMessageStatus) || 'completed',
    metadata: row.metadata as Record<string, unknown> | undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

// List chat messages for a project
chat.get('/', async (c) => {
  const projectId = c.req.query('projectId');
  const limit = parseInt(c.req.query('limit') || '100');
  const offset = parseInt(c.req.query('offset') || '0');

  console.log('[Chat API] Listing messages for project:', projectId, 'limit:', limit, 'offset:', offset);

  if (!projectId) {
    return c.json({ error: 'projectId is required' }, 400);
  }

  const result = await supabase
    .from('chat_messages')
    .select('*')
    .eq('project_id', projectId)
    .order('created_at', { ascending: true })
    .range(offset, offset + limit - 1);

  if (result.error) {
    console.error('[Chat API] Database error:', result.error);
    return c.json({ error: result.error.message || 'Database error' }, 500);
  }

  const data = result.data as Record<string, unknown>[] | null;
  const messages = data ? data.map(formatChatMessage) : [];
  
  console.log('[Chat API] Found', messages.length, 'messages for project', projectId);

  return c.json({ messages }, 200);
});

// Get a single chat message
chat.get('/:id', async (c) => {
  const id = c.req.param('id');

  const result = await supabase
    .from('chat_messages')
    .select('*')
    .eq('id', id)
    .single();

  if (result.error) {
    if (result.error.code === 'PGRST116') {
      return c.json({ error: 'Message not found' }, 404);
    }
    return c.json({ error: result.error.message || 'Database error' }, 500);
  }

  return c.json({ message: formatChatMessage(result.data as Record<string, unknown>) }, 200);
});

// Create a new chat message
chat.post('/', zValidator('json', createMessageSchema), async (c) => {
  const body = c.req.valid('json');
  
  console.log('[Chat API] Creating message:', { 
    projectId: body.projectId, 
    role: body.role, 
    content: body.content?.slice(0, 50) || '(empty)',
    status: body.status 
  });

  const result = await supabase
    .from('chat_messages')
    .insert({
      project_id: body.projectId,
      generation_id: body.generationId || null,
      role: body.role,
      content: body.content,
      status: body.status || 'completed',
      metadata: body.metadata || {},
    })
    .select()
    .single();

  if (result.error) {
    console.error('[Chat API] Database error:', result.error);
    return c.json({ error: result.error.message || 'Failed to create message' }, 500);
  }

  const message = formatChatMessage(result.data as Record<string, unknown>);
  console.log('[Chat API] Message created:', { id: message.id, role: message.role, content: message.content?.slice(0, 50) });
  return c.json({ message }, 201);
});

// Batch create messages (for syncing)
chat.post('/batch', async (c) => {
  const body = await c.req.json();
  
  if (!Array.isArray(body.messages)) {
    return c.json({ error: 'messages array is required' }, 400);
  }

  const messages = body.messages.map((msg: Record<string, unknown>) => ({
    project_id: msg.projectId,
    generation_id: msg.generationId || null,
    role: msg.role,
    content: msg.content,
    status: msg.status || 'completed',
    metadata: msg.metadata || {},
  }));

  const result = await supabase
    .from('chat_messages')
    .insert(messages)
    .select();

  if (result.error) {
    console.error('Database error:', result.error);
    return c.json({ error: result.error.message || 'Failed to create messages' }, 500);
  }

  const data = result.data as Record<string, unknown>[] | null;
  return c.json({ messages: data ? data.map(formatChatMessage) : [] }, 201);
});

// Update a chat message
chat.patch('/:id', zValidator('json', updateMessageSchema), async (c) => {
  const id = c.req.param('id');
  const body = c.req.valid('json');

  const updates: Record<string, unknown> = {};
  if (body.content !== undefined) updates.content = body.content;
  if (body.status !== undefined) updates.status = body.status;
  if (body.generationId !== undefined) updates.generation_id = body.generationId;
  if (body.metadata !== undefined) updates.metadata = body.metadata;

  if (Object.keys(updates).length === 0) {
    return c.json({ error: 'No updates provided' }, 400);
  }

  const result = await supabase
    .from('chat_messages')
    .update(updates)
    .eq('id', id)
    .select()
    .single();

  if (result.error) {
    if (result.error.code === 'PGRST116') {
      return c.json({ error: 'Message not found' }, 404);
    }
    return c.json({ error: result.error.message || 'Failed to update message' }, 500);
  }

  return c.json({ message: formatChatMessage(result.data as Record<string, unknown>) }, 200);
});

// Delete a chat message
chat.delete('/:id', async (c) => {
  const id = c.req.param('id');

  const result = await supabase
    .from('chat_messages')
    .delete()
    .eq('id', id);

  if (result.error) {
    console.error('Database error:', result.error);
    return c.json({ error: result.error.message || 'Failed to delete message' }, 500);
  }

  return c.json({ success: true }, 200);
});

// Clear all messages for a project
chat.delete('/project/:projectId', async (c) => {
  const projectId = c.req.param('projectId');

  const result = await supabase
    .from('chat_messages')
    .delete()
    .eq('project_id', projectId);

  if (result.error) {
    console.error('Database error:', result.error);
    return c.json({ error: result.error.message || 'Failed to clear messages' }, 500);
  }

  return c.json({ success: true }, 200);
});

export default chat;

