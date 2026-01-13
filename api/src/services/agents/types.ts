/**
 * Agent System Types
 * 
 * Defines the core types for the multi-agent orchestration system.
 */

import type { DataSource, GeneratedCode, GeneratedFile } from '../../types';

// Re-export common types
export type { DataSource, GeneratedCode, GeneratedFile };

// ============================================================================
// Agent Intent Types
// ============================================================================

/**
 * The type of action the user wants to perform
 */
export type UserIntent = 
  | 'create'      // Create a new UI from scratch
  | 'update'      // Incrementally update existing UI
  | 'fix'         // Fix a specific bug/error
  | 'clarify';    // Need more information from user

/**
 * Result from the Intent Classification Agent
 */
export interface IntentClassification {
  intent: UserIntent;
  confidence: number;
  reasoning: string;
  
  /** For 'update' intent - what specifically to change */
  updateScope?: {
    /** Files likely to be affected */
    affectedFiles?: string[];
    /** Type of change */
    changeType?: 'add_feature' | 'modify_feature' | 'remove_feature' | 'styling' | 'refactor';
    /** Summary of the change */
    changeSummary?: string;
  };
  
  /** For 'fix' intent - details about the fix */
  fixScope?: {
    /** The error/issue being fixed */
    errorDescription?: string;
    /** File where the error occurs */
    errorFile?: string;
    /** Line number if known */
    errorLine?: number;
  };
  
  /** For 'clarify' intent - questions to ask */
  clarifyingQuestions?: string[];
}

// ============================================================================
// Agent Context Types
// ============================================================================

/**
 * Context passed to all agents
 */
export interface AgentContext {
  /** The user's current request */
  userPrompt: string;
  
  /** Project ID */
  projectId: string;
  
  /** Available data sources */
  dataSources: DataSource[];
  
  /** Resolved parameter values (e.g., orgId, workspaceId) */
  resolvedParameters?: Record<string, Record<string, string>>;
  
  /** Existing generated code (if any) - for updates/fixes */
  existingCode?: GeneratedCode;
  
  /** Previous generations for context */
  previousGenerations?: {
    version: number;
    prompt: string;
    files: string[];
  }[];
  
  /** Chat history for context */
  chatHistory?: {
    role: 'user' | 'assistant';
    content: string;
  }[];
  
  /** Debug mode - enables verbose logging */
  debug?: boolean;
  
  /** Whether this is a retry of a previous operation */
  isRetry?: boolean;
}

// ============================================================================
// Agent Result Types
// ============================================================================

/**
 * Result from the Endpoint Analysis Agent
 */
export interface EndpointAnalysisResult {
  endpoints: {
    dataSourceId: string;
    path: string;
    method: string;
    reason: string;
    isPrimaryEndpoint?: boolean;
    requiredParameters: {
      name: string;
      description: string;
      questionForUser: string;
    }[];
  }[];
  primaryEndpointForValidation?: string;
  clarifyingQuestions?: string[];
  summary: string;
}

/**
 * A planned file operation
 */
export interface FilePlan {
  /** File path */
  path: string;
  
  /** Operation to perform */
  operation: 'create' | 'update' | 'delete';
  
  /** Why this file is being created/updated */
  reason: string;
  
  /** For updates - what sections to modify */
  updateSections?: {
    startLine?: number;
    endLine?: number;
    description: string;
  }[];
  
  /** Dependencies (files that must be created first) */
  dependencies?: string[];
}

/**
 * Result from the Planning Agent
 */
export interface PlanningResult {
  /** High-level summary of the plan */
  summary: string;
  
  /** Files to be created/updated/deleted */
  files: FilePlan[];
  
  /** Dependencies to add to package.json */
  dependencies?: string[];
  
  /** Dev dependencies to add */
  devDependencies?: string[];
  
  /** Estimated complexity (1-10) */
  complexity?: number;
}

/**
 * Result from generating a single file
 */
export interface FileGenerationResult {
  path: string;
  content: string;
  operation: 'create' | 'update';
  success: boolean;
  error?: string;
  /** Diff information if generated via diff mode (for updates) */
  diff?: {
    path: string;
    hunks: Array<{
      oldStart: number;
      oldLines: number;
      newStart: number;
      newLines: number;
      lines: Array<{
        type: 'add' | 'remove' | 'context';
        content: string;
        lineNumber?: number;
      }>;
    }>;
    description?: string;
  };
}

// ============================================================================
// Agent Event Types (for streaming)
// ============================================================================

export type AgentEventType =
  | 'agent_start'
  | 'agent_thinking'
  | 'agent_complete'
  | 'agent_error'
  | 'plan_ready'
  | 'file_start'
  | 'file_chunk'
  | 'file_complete'
  | 'interrupt'
  | 'done';

export interface AgentEvent {
  type: AgentEventType;
  agent?: string;
  data?: unknown;
  timestamp: number;
}

// ============================================================================
// Agent Interface
// ============================================================================

/**
 * Base interface for all agents
 */
export interface Agent<TInput, TOutput> {
  /** Agent name for logging/debugging */
  name: string;
  
  /** Agent description */
  description: string;
  
  /** Execute the agent */
  execute(input: TInput, context: AgentContext): Promise<TOutput>;
}

/**
 * Callback for streaming agent events
 */
export type AgentEventCallback = (event: AgentEvent) => void;

