/**
 * Agent Logger
 * 
 * Stores all agent communications for traceability and debugging.
 * Logs are stored in the database for persistence across sessions.
 */

import { supabase } from '../../db/client';
import type { AgentEvent, AgentEventType } from './types';

export interface AgentLogEntry {
  id: string;
  projectId: string;
  generationId?: string;
  logType: AgentEventType | 'prompt' | 'response';
  agentName?: string;
  content?: string;
  data?: Record<string, unknown>;
  durationMs?: number;
  createdAt: Date;
}

/**
 * Log an agent event to the database
 */
export async function logAgentEvent(params: {
  projectId: string;
  generationId?: string;
  event: AgentEvent;
}): Promise<void> {
  const { projectId, generationId, event } = params;
  
  try {
    await supabase.from('agent_logs').insert({
      project_id: projectId,
      generation_id: generationId || null,
      log_type: event.type,
      agent_name: event.agent || null,
      data: event.data || {},
      created_at: new Date(event.timestamp).toISOString(),
    });
  } catch (error) {
    // Don't fail the generation if logging fails
    console.error('[AgentLogger] Failed to log event:', error);
  }
}

/**
 * Log a prompt sent to an agent
 */
export async function logAgentPrompt(params: {
  projectId: string;
  generationId?: string;
  agentName: string;
  systemPrompt: string;
  userPrompt: string;
}): Promise<void> {
  const { projectId, generationId, agentName, systemPrompt, userPrompt } = params;
  
  try {
    await supabase.from('agent_logs').insert({
      project_id: projectId,
      generation_id: generationId || null,
      log_type: 'prompt',
      agent_name: agentName,
      content: userPrompt,
      data: {
        systemPrompt: systemPrompt.slice(0, 10000), // Truncate if too long
        userPromptPreview: userPrompt.slice(0, 1000),
        systemPromptLength: systemPrompt.length,
        userPromptLength: userPrompt.length,
      },
    });
  } catch (error) {
    console.error('[AgentLogger] Failed to log prompt:', error);
  }
}

/**
 * Log a response from an agent
 */
export async function logAgentResponse(params: {
  projectId: string;
  generationId?: string;
  agentName: string;
  response: string;
  durationMs: number;
  tokenCount?: number;
}): Promise<void> {
  const { projectId, generationId, agentName, response, durationMs, tokenCount } = params;
  
  try {
    await supabase.from('agent_logs').insert({
      project_id: projectId,
      generation_id: generationId || null,
      log_type: 'response',
      agent_name: agentName,
      content: response.slice(0, 50000), // Truncate very long responses
      duration_ms: durationMs,
      data: {
        responseLength: response.length,
        tokenCount: tokenCount,
        responsePreview: response.slice(0, 500),
      },
    });
  } catch (error) {
    console.error('[AgentLogger] Failed to log response:', error);
  }
}

/**
 * Get agent logs for a generation
 */
export async function getAgentLogs(generationId: string): Promise<AgentLogEntry[]> {
  const { data, error } = await supabase
    .from('agent_logs')
    .select('*')
    .eq('generation_id', generationId)
    .order('created_at', { ascending: true });

  if (error) {
    console.error('[AgentLogger] Failed to get logs:', error);
    return [];
  }

  return (data || []).map((row: Record<string, unknown>) => ({
    id: String(row.id),
    projectId: String(row.project_id),
    generationId: row.generation_id ? String(row.generation_id) : undefined,
    logType: row.log_type as AgentEventType | 'prompt' | 'response',
    agentName: row.agent_name ? String(row.agent_name) : undefined,
    content: row.content ? String(row.content) : undefined,
    data: row.data as Record<string, unknown> | undefined,
    durationMs: row.duration_ms ? Number(row.duration_ms) : undefined,
    createdAt: new Date(String(row.created_at)),
  }));
}

/**
 * Get agent logs for a project (all generations)
 */
export async function getProjectAgentLogs(
  projectId: string,
  limit = 100
): Promise<AgentLogEntry[]> {
  const { data, error } = await supabase
    .from('agent_logs')
    .select('*')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    console.error('[AgentLogger] Failed to get project logs:', error);
    return [];
  }

  return (data || []).map((row: Record<string, unknown>) => ({
    id: String(row.id),
    projectId: String(row.project_id),
    generationId: row.generation_id ? String(row.generation_id) : undefined,
    logType: row.log_type as AgentEventType | 'prompt' | 'response',
    agentName: row.agent_name ? String(row.agent_name) : undefined,
    content: row.content ? String(row.content) : undefined,
    data: row.data as Record<string, unknown> | undefined,
    durationMs: row.duration_ms ? Number(row.duration_ms) : undefined,
    createdAt: new Date(String(row.created_at)),
  }));
}

/**
 * Create a logging wrapper for agent events
 */
export function createAgentEventLogger(
  projectId: string,
  generationId?: string
): (event: AgentEvent) => void {
  return (event: AgentEvent) => {
    // Log to console for immediate visibility
    console.log(`[Agent:${event.agent || 'System'}] ${event.type}:`, event.data);
    
    // Persist to database (async, don't await)
    logAgentEvent({ projectId, generationId, event }).catch(() => {
      // Silently ignore logging errors
    });
  };
}

