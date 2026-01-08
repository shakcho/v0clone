/**
 * Agent System
 * 
 * Multi-agent orchestration for intelligent code generation.
 * 
 * Structure:
 * - orchestrator.ts - Main coordination logic
 * - intent-agent.ts - Determines user intent (create/update/fix)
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
export { intentAgent } from './intent-agent';
export { runPlanningAgent, applyPlanningFallbacks } from './planning-agent';
export { generateFile, generateFiles, getFileType } from './file-generation-agent';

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
export { orchestrate, type OrchestratorOptions, type OrchestratorResult } from './orchestrator';
