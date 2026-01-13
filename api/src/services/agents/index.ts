/**
 * Agent System
 * 
 * Multi-agent orchestration for intelligent code generation.
 * 
 * Structure:
 * - orchestrator/ - Main coordination logic [modular]
 * - intent-agent/ - Determines user intent (create/update/fix) [modular]
 * - planning-agent.ts - Plans which files to create/update
 * - file-generation-agent.ts - Generates individual code files
 * - prompts/ - Prompt templates for each agent
 * - constants.ts - Shared constants (models, dependencies)
 * - types.ts - TypeScript types
 */

// Types
export * from './types';

// Constants
export { 
  PLANNING_MODEL, 
  FILE_GEN_MODEL, 
  PRE_INSTALLED_DEPENDENCIES,
  SHADCN_COMPONENTS,
} from './constants';

// Agents
export { intentAgent } from './intent-agent/index';
export { runPlanningAgent, applyPlanningFallbacks } from './planning-agent/index';
export { generateFile, generateFiles, getFileType } from './file-generation-agent/index';

// Agent Logger
export {
  logAgentEvent,
  logAgentPrompt,
  logAgentResponse,
  getAgentLogs,
  getProjectAgentLogs,
  createAgentEventLogger,
  type AgentLogEntry,
} from './agent-logger';

// Prompts
export * from './prompts';

// Orchestrator
export { orchestrate, type OrchestratorOptions, type OrchestratorResult } from './orchestrator/index';
