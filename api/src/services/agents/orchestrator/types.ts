/**
 * Orchestrator Types
 * 
 * Types specific to the agent orchestrator.
 */

import type { DataSource, GeneratedCode, GeneratedFile } from '../../../types';
import type { 
  AgentEventCallback,
  IntentClassification,
  PlanningResult,
} from '../types';

/**
 * Options for running the orchestrator
 */
export interface OrchestratorOptions {
  projectId: string;
  generationId?: string;
  prompt: string;
  dataSources: DataSource[];
  existingCode?: GeneratedCode;
  chatHistory?: { role: 'user' | 'assistant'; content: string }[];
  parameterValues?: Record<string, Record<string, string>>;
  designSystem?: 'shadcn' | 'custom';
  onEvent?: AgentEventCallback;
  onFileGenerated?: (file: GeneratedFile, allFiles: GeneratedFile[]) => Promise<void>;
  partialProgress?: {
    plan?: PlanningResult;
    generatedFiles?: GeneratedFile[];
    intent?: IntentClassification;
  };
  debug?: boolean;
}

/**
 * Result from the orchestrator
 */
export interface OrchestratorResult {
  success: boolean;
  intent: IntentClassification;
  generatedCode?: GeneratedCode;
  interrupt?: {
    type: string;
    message: string;
    questions: unknown[];
  };
  error?: string;
}

/**
 * Categorized data sources by type
 */
export interface CategorizedDataSources {
  rest: DataSource[];
  kognitos: DataSource[];
  postgresql: DataSource[];
  graphql: DataSource[];
}

/**
 * Decision about whether to skip preflight
 */
export interface PreflightSkipDecision {
  skip: boolean;
  reason: string;
}
