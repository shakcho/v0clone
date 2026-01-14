/**
 * Planning Agent Types
 */

import type { 
  AgentContext, 
  AgentEventCallback,
  IntentClassification,
  EndpointAnalysisResult,
  PlanningResult,
} from '../types';

/**
 * Options for running the planning agent
 */
export interface PlanningAgentOptions {
  context: AgentContext;
  intent: IntentClassification;
  endpointAnalysis: EndpointAnalysisResult | null;
  onEvent?: AgentEventCallback;
}

/**
 * Simplified file info for prompts
 */
export interface ExistingFileInfo {
  path: string;
  size: number;
  /** Detected patterns in the file (e.g., DATABASE_CONNECTION, ENV_FILE) */
  patterns?: string[];
  /** Brief content preview for important config files */
  contentPreview?: string;
}

/**
 * Simplified data source info for prompts
 */
export interface DataSourceInfo {
  name: string;
  type: string;
  /** Schema description for the data source */
  schemaDescription?: string;
}

/**
 * Re-export types
 */
export type { 
  AgentContext, 
  AgentEventCallback,
  IntentClassification,
  EndpointAnalysisResult,
  PlanningResult,
};
