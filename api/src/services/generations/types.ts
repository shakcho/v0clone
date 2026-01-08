/**
 * Types for the generations service
 */

import type { DataSource, GeneratedCode, GenerationStatus } from '../../types';

// ============================================================================
// Database Types
// ============================================================================

export interface GenerationRow {
  id: string;
  project_id: string;
  version: number;
  prompt: string;
  data_source_ids: string[];
  generated_code: GeneratedCode;
  status: GenerationStatus;
  metadata?: Record<string, unknown>;
  created_at: string;
}

export interface ProjectRow {
  id: string;
  design_system: string;
  selected_data_sources: string[];
}

// ============================================================================
// Service Types
// ============================================================================

export interface GenerationContext {
  projectId: string;
  prompt: string;
  project: ProjectRow;
  dataSources: DataSource[];
  dataSourceIds: string[];
  existingCode?: GeneratedCode;
  chatHistory: Array<{ role: 'user' | 'assistant'; content: string }>;
}

export interface CreateGenerationResult {
  generationId: string;
  version: number;
}

export interface StreamCallbacks {
  onInit: (data: { generationId: string; version: number }) => void;
  onEvent: (event: string, data: unknown) => void;
  onComplete: (generation: GenerationRow) => void;
  onError: (error: Error) => void;
}

// ============================================================================
// API Response Types
// ============================================================================

export interface FormattedGeneration {
  id: string;
  projectId: string;
  version: number;
  prompt: string;
  dataSourceIds: string[];
  generatedCode: GeneratedCode;
  status: GenerationStatus;
  createdAt: string;
}

