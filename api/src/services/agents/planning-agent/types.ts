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
}

/**
 * Simplified data source info for prompts
 */
export interface DataSourceInfo {
  name: string;
  type: string;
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
