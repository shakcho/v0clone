/**
 * Data Source Service
 * 
 * Handles loading and formatting data sources for generation
 */

import { supabase } from '../../db/client';
import type { DataSource } from '../../types';

/**
 * Load data sources by IDs with full schema information
 */
export async function loadDataSources(dataSourceIds: string[]): Promise<DataSource[]> {
  if (dataSourceIds.length === 0) {
    return [];
  }

  const { data, error } = await supabase
    .from('data_sources')
    .select('*')
    .in('id', dataSourceIds);

  if (error) {
    throw new Error(`Failed to load data sources: ${error.message}`);
  }

  return formatDataSources(data || []);
}

/**
 * Get data source IDs configured for a project
 */
export async function getProjectDataSourceIds(projectId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('projects')
    .select('selected_data_sources')
    .eq('id', projectId)
    .single();

  if (error) {
    throw new Error(`Failed to load project: ${error.message}`);
  }

  return (data?.selected_data_sources as string[]) || [];
}

/**
 * Format raw database rows into DataSource objects
 */
export function formatDataSources(rows: Record<string, unknown>[]): DataSource[] {
  return rows.map((ds) => ({
    id: String(ds.id),
    projectId: ds.project_id ? String(ds.project_id) : undefined,
    type: String(ds.type) as DataSource['type'],
    name: String(ds.name),
    description: ds.description ? String(ds.description) : undefined,
    config: ds.config as DataSource['config'],
    schema: ds.schema_raw
      ? {
          raw: String(ds.schema_raw),
          parsed: ds.schema_parsed as DataSource['schema']['parsed'],
        }
      : undefined,
    createdAt: String(ds.created_at),
    updatedAt: String(ds.updated_at),
  }));
}

/**
 * Validate that all data sources have schemas
 */
export function validateDataSourceSchemas(dataSources: DataSource[]): {
  valid: boolean;
  missingSchemas: string[];
} {
  const missingSchemas = dataSources
    .filter((ds) => !ds.schema?.raw)
    .map((ds) => ds.name);

  return {
    valid: missingSchemas.length === 0,
    missingSchemas,
  };
}

