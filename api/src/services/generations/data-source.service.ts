/**
 * Data Source Service
 * 
 * Handles loading and formatting data sources for generation
 */

import { supabase } from '../../db/client';
import type { DataSource, KognitosAutomation, KognitosParsedSchema } from '../../types';

// ============================================================================
// Selection Key Utilities
// ============================================================================

/**
 * Selection key format:
 * - Regular data source: "dataSourceId"
 * - Kognitos automation: "dataSourceId:automationId"
 */

export interface ParsedSelectionKey {
  dataSourceId: string;
  automationId?: string;
  isAutomation: boolean;
}

/**
 * Parse a selection key into its components
 */
export function parseSelectionKey(key: string): ParsedSelectionKey {
  const parts = key.split(':');
  if (parts.length === 2) {
    return {
      dataSourceId: parts[0],
      automationId: parts[1],
      isAutomation: true,
    };
  }
  return {
    dataSourceId: key,
    isAutomation: false,
  };
}

/**
 * Get unique data source IDs from selection keys
 */
export function getUniqueDataSourceIds(selectedKeys: string[]): string[] {
  const ids = new Set<string>();
  for (const key of selectedKeys) {
    const parsed = parseSelectionKey(key);
    ids.add(parsed.dataSourceId);
  }
  return Array.from(ids);
}

/**
 * Get selected automation IDs for a specific Kognitos data source
 */
export function getSelectedAutomationIds(selectedKeys: string[], dataSourceId: string): string[] {
  return selectedKeys
    .map(parseSelectionKey)
    .filter(parsed => parsed.dataSourceId === dataSourceId && parsed.isAutomation)
    .map(parsed => parsed.automationId!)
    .filter(Boolean);
}

// ============================================================================
// Data Source Loading
// ============================================================================

/**
 * Load data sources by selection keys with full schema information.
 * Handles both regular data source IDs and automation-level selection keys.
 * 
 * For Kognitos data sources with automation-level selections, the returned
 * data source will have its schema filtered to only include selected automations.
 */
export async function loadDataSources(selectionKeys: string[]): Promise<DataSource[]> {
  if (selectionKeys.length === 0) {
    return [];
  }

  // Extract unique data source IDs from selection keys
  const dataSourceIds = getUniqueDataSourceIds(selectionKeys);

  const { data, error } = await supabase
    .from('data_sources')
    .select('*')
    .in('id', dataSourceIds);

  if (error) {
    throw new Error(`Failed to load data sources: ${error.message}`);
  }

  const dataSources = formatDataSources(data || []);

  // Filter Kognitos automations based on selection keys
  return dataSources.map(ds => {
    if (ds.type === 'kognitos') {
      return filterKognitosAutomations(ds, selectionKeys);
    }
    return ds;
  });
}

/**
 * Filter a Kognitos data source to only include selected automations
 */
export function filterKognitosAutomations(
  dataSource: DataSource,
  selectionKeys: string[]
): DataSource {
  if (dataSource.type !== 'kognitos' || !dataSource.schema?.parsed) {
    return dataSource;
  }

  const selectedAutomationIds = getSelectedAutomationIds(selectionKeys, dataSource.id);
  
  // If no automation-level selections, return the full data source
  if (selectedAutomationIds.length === 0) {
    return dataSource;
  }

  const parsed = dataSource.schema.parsed as { kognitos?: KognitosParsedSchema };
  if (!parsed.kognitos?.automations) {
    return dataSource;
  }

  // Filter automations to only selected ones
  const filteredAutomations = parsed.kognitos.automations.filter(
    automation => selectedAutomationIds.includes(automation.id)
  );

  // Create new schema with filtered automations
  const filteredKognitos: KognitosParsedSchema = {
    ...parsed.kognitos,
    automations: filteredAutomations,
  };

  const filteredParsed = {
    ...parsed,
    kognitos: filteredKognitos,
  };

  // Regenerate raw schema with only selected automations
  const filteredRaw = generateFilteredKognitosRawSchema(filteredKognitos);

  return {
    ...dataSource,
    schema: {
      raw: filteredRaw,
      parsed: filteredParsed,
    },
  };
}

/**
 * Generate a human-readable raw schema for filtered Kognitos automations
 */
function generateFilteredKognitosRawSchema(kognitos: KognitosParsedSchema): string {
  let schema = `# Kognitos Automation Platform\n\n`;
  schema += `Organization ID: ${kognitos.organizationId}\n`;
  schema += `Workspace ID: ${kognitos.workspaceId}\n`;
  schema += `API Base URL: ${kognitos.baseUrl}\n\n`;

  schema += `## Selected Automations (${kognitos.automations.length} total)\n\n`;

  for (const automation of kognitos.automations) {
    const title = automation.displayName || automation.name;
    schema += `### ${title}\n`;
    schema += `- ID: ${automation.id}\n`;
    schema += `- Name: ${automation.name}\n`;
    if (automation.displayName) {
      schema += `- Display Name: ${automation.displayName}\n`;
    }
    schema += `- Status: ${automation.status}\n`;
    if (automation.description) {
      schema += `- Description: ${automation.description}\n`;
    }
    if (automation.englishCode) {
      schema += `- English Code:\n\`\`\`\n${automation.englishCode}\n\`\`\`\n`;
    }
    if (automation.inputSpecs && automation.inputSpecs.length > 0) {
      schema += `- Input Specifications:\n`;
      for (const spec of automation.inputSpecs) {
        schema += `  - **${spec.name}**`;
        if (spec.type) schema += ` (${spec.type})`;
        if (spec.required) schema += ` [required]`;
        if (spec.description) schema += `: ${spec.description}`;
        if (spec.default !== undefined) schema += ` (default: ${JSON.stringify(spec.default)})`;
        schema += '\n';
      }
    }
    if (automation.version) {
      schema += `- Version: ${automation.version}\n`;
    }
    schema += '\n';
  }

  return schema;
}

/**
 * Get a specific automation's schema from a Kognitos data source
 */
export function getAutomationSchema(
  dataSource: DataSource,
  automationId: string
): KognitosAutomation | null {
  if (dataSource.type !== 'kognitos' || !dataSource.schema?.parsed) {
    return null;
  }

  const parsed = dataSource.schema.parsed as { kognitos?: KognitosParsedSchema };
  if (!parsed.kognitos?.automations) {
    return null;
  }

  return parsed.kognitos.automations.find(a => a.id === automationId) || null;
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

