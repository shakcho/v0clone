/**
 * Event Emitter
 * 
 * Handles event emission and logging for the orchestrator.
 */

import type { AgentEvent, AgentEventCallback } from '../types';
import { logAgentEvent } from '../agent-logger';
import { logger } from '../../../lib/logger';

// Create agent-specific logger
const agentLog = logger.child({ scope: 'agent' });

/**
 * Context for logging during orchestration
 */
interface LogContext {
  projectId: string;
  generationId?: string;
}

let currentLogContext: LogContext | null = null;

/**
 * Set the logging context for the current orchestration run
 */
export function setLogContext(context: LogContext): void {
  currentLogContext = context;
}

/**
 * Clear the logging context
 */
export function clearLogContext(): void {
  currentLogContext = null;
}

/**
 * Emit an agent event
 */
export function emit(
  callback: AgentEventCallback | undefined, 
  event: Omit<AgentEvent, 'timestamp'>
): void {
  const fullEvent: AgentEvent = { ...event, timestamp: Date.now() };
  
  if (callback) {
    callback(fullEvent);
  }
  
  if (currentLogContext) {
    logAgentEvent({
      projectId: currentLogContext.projectId,
      generationId: currentLogContext.generationId,
      event: fullEvent,
    }).catch(() => {
      // Silently ignore logging errors
    });
  }
}

/**
 * Log a message from an agent
 */
export function log(agent: string, message: string): void {
  agentLog.info({ agent }, message);
}
