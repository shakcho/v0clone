/**
 * Planning Agent Event Emitter
 */

import type { AgentEvent, AgentEventCallback } from '../types';
import { logger } from '../../../lib/logger';

const AGENT_NAME = 'PlanningAgent';

// Create planning agent logger
const planningLog = logger.child({ scope: 'planning-agent' });

/**
 * Emit an agent event
 */
export function emit(
  callback: AgentEventCallback | undefined, 
  event: Omit<AgentEvent, 'timestamp'>
): void {
  if (callback) {
    callback({ ...event, timestamp: Date.now() });
  }
}

/**
 * Log a message from the planning agent
 */
export function log(message: string): void {
  planningLog.info({ agent: AGENT_NAME }, message);
}
