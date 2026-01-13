/**
 * File Generation Agent Event Emitter
 */

import type { AgentEvent, AgentEventCallback } from '../types';
import { logger } from '../../../lib/logger';

const AGENT_NAME = 'FileGenerationAgent';

// Create file generation logger
const fileGenLog = logger.child({ scope: 'file-gen-agent' });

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
 * Log a message from the file generation agent
 */
export function log(message: string): void {
  fileGenLog.info({ agent: AGENT_NAME }, message);
}

/**
 * Log a message from the code generation agent (batch level)
 */
export function logBatch(message: string): void {
  fileGenLog.info({ agent: 'CodeGenerationAgent' }, message);
}
