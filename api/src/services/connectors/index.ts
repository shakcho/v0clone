import type { DataSource, DataSourceSchema, RestConfig, GraphQLConfig, KognitosConfig } from '../../types';
import { introspectRestApi, generateRestSchemaDescription } from './rest';
import { introspectGraphQL, generateGraphQLSchemaDescription } from './graphql';
import { 
  introspectPostgreSQL, 
  generatePostgreSQLSchemaDescription,
  validatePostgreSQLConnection,
  getAvailableSchemas,
  getAvailableTables
} from './postgresql';
import {
  introspectKognitos,
  generateKognitosSchemaDescription,
  validateKognitosConnection,
  getAvailableAutomations
} from './kognitos';
import { 
  generateDataSourcePrompt,
  buildUnifiedDataContext,
  type UnifiedDataContext,
  type DataSourceContext
} from './schema-builder';

export async function introspectDataSource(dataSource: DataSource): Promise<DataSourceSchema> {
  switch (dataSource.type) {
    case 'rest':
      if (dataSource.config.type !== 'rest') {
        throw new Error('Invalid config type for REST data source');
      }
      return introspectRestApi(dataSource.config);

    case 'graphql':
      if (dataSource.config.type !== 'graphql') {
        throw new Error('Invalid config type for GraphQL data source');
      }
      return introspectGraphQL(dataSource.config);

    case 'postgresql':
      if (dataSource.config.type !== 'postgresql') {
        throw new Error('Invalid config type for PostgreSQL data source');
      }
      return introspectPostgreSQL(dataSource.config);

    case 'kognitos':
      if (dataSource.config.type !== 'kognitos') {
        throw new Error('Invalid config type for Kognitos data source');
      }
      return introspectKognitos(dataSource.config);

    default:
      throw new Error(`Unsupported data source type: ${dataSource.type}`);
  }
}

/**
 * Generate a human-readable description of a data source for the AI to use.
 * This includes the base URL which is CRITICAL for generating correct API calls.
 */
export function generateSchemaDescription(dataSource: DataSource): string {
  if (!dataSource.schema) {
    return `Data Source: ${dataSource.name}\nNo schema available for this data source.`;
  }

  // Start with data source name and type
  let description = `## Data Source: ${dataSource.name}\n`;
  description += `Type: ${dataSource.type.toUpperCase()}\n`;
  if (dataSource.description) {
    description += `Description: ${dataSource.description}\n`;
  }
  description += '\n';

  // CRITICAL: Determine and display the base URL prominently
  if (dataSource.type === 'rest') {
    const config = dataSource.config as RestConfig;
    // Priority: 1) parsed schema baseUrl, 2) config baseUrl, 3) derived from specUrl/docsUrl
    const baseUrl = dataSource.schema.parsed.baseUrl 
      || config.baseUrl 
      || deriveBaseUrl(config.specUrl || config.docsUrl || '');
    
    // Check for dynamic parameters that need user input
    const dynamicParams = dataSource.schema.parsed.dynamicParameters;
    if (dynamicParams && dynamicParams.length > 0) {
      const baseUrlParams = dynamicParams.filter(p => p.location === 'baseUrl');
      if (baseUrlParams.length > 0) {
        description += `┌─────────────────────────────────────────────────────────────────────┐\n`;
        description += `│  ⚠️  CRITICAL: DYNAMIC PARAMETERS DETECTED                          │\n`;
        description += `├─────────────────────────────────────────────────────────────────────┤\n`;
        description += `│  The base URL contains parameters that need user input:            │\n`;
        for (const param of baseUrlParams) {
          description += `│  - ${param.name}: ${param.userQuestion.substring(0, 52).padEnd(52)} │\n`;
        }
        description += `├─────────────────────────────────────────────────────────────────────┤\n`;
        description += `│  ⛔ STOP! Ask the user for these values before generating code     │\n`;
        description += `│  Do NOT use undefined/null/placeholder values!                     │\n`;
        description += `└─────────────────────────────────────────────────────────────────────┘\n\n`;
      }
    }
    
    if (baseUrl) {
      description += `┌─────────────────────────────────────────────────────────────────────┐\n`;
      description += `│  API BASE URL: ${baseUrl.padEnd(53)} │\n`;
      description += `│  You MUST use this URL for all fetch() calls                       │\n`;
      description += `└─────────────────────────────────────────────────────────────────────┘\n\n`;
    }
  } else if (dataSource.type === 'graphql') {
    const config = dataSource.config as GraphQLConfig;
    if (config.endpoint) {
      description += `┌─────────────────────────────────────────────────────────────────────┐\n`;
      description += `│  GRAPHQL ENDPOINT: ${config.endpoint.padEnd(49)} │\n`;
      description += `│  You MUST use this endpoint for all GraphQL queries                │\n`;
      description += `└─────────────────────────────────────────────────────────────────────┘\n\n`;
    }
  } else if (dataSource.type === 'kognitos') {
    const config = dataSource.config as KognitosConfig;
    description += `┌─────────────────────────────────────────────────────────────────────┐\n`;
    description += `│  KOGNITOS AUTOMATION PLATFORM                                       │\n`;
    description += `│  Organization: ${config.organizationId.padEnd(52)} │\n`;
    description += `│  Workspace: ${config.workspaceId.padEnd(55)} │\n`;
    description += `└─────────────────────────────────────────────────────────────────────┘\n\n`;
  }

  // Add the schema-specific description
  switch (dataSource.type) {
    case 'rest':
      description += generateRestSchemaDescription(dataSource.schema);
      break;

    case 'graphql':
      description += generateGraphQLSchemaDescription(dataSource.schema);
      break;

    case 'postgresql':
      description += generatePostgreSQLSchemaDescription(dataSource.schema);
      break;

    case 'kognitos':
      description += generateKognitosSchemaDescription(dataSource.schema);
      break;

    default:
      description += 'Unknown data source type.';
  }

  return description;
}

/**
 * Derive base URL from a spec/docs URL
 * e.g., https://boozeapi.com/api/docs/ -> https://boozeapi.com/api
 */
function deriveBaseUrl(url: string): string {
  if (!url) return '';
  
  try {
    const parsed = new URL(url);
    // Remove common docs paths
    let path = parsed.pathname;
    path = path.replace(/\/(docs|swagger|openapi|api-docs|redoc|api\/docs)\/?.*$/i, '');
    path = path.replace(/\/(swagger\.json|openapi\.json|openapi\.yaml|swagger\.yaml)$/i, '');
    
    // If the path ends with /api, keep it
    // Otherwise, try to find /api in the path
    if (!path.endsWith('/api') && !path.includes('/api/')) {
      // Check if the original URL contains /api
      if (parsed.pathname.includes('/api')) {
        const apiIndex = parsed.pathname.indexOf('/api');
        path = parsed.pathname.substring(0, apiIndex + 4);
      }
    }
    
    return `${parsed.protocol}//${parsed.host}${path}`.replace(/\/$/, '');
  } catch {
    return url;
  }
}

export {
  // Introspection functions
  introspectRestApi,
  introspectGraphQL,
  introspectPostgreSQL,
  introspectKognitos,
  // Legacy description generators (kept for compatibility)
  generateRestSchemaDescription,
  generateGraphQLSchemaDescription,
  generatePostgreSQLSchemaDescription,
  generateKognitosSchemaDescription,
  // PostgreSQL utilities
  validatePostgreSQLConnection,
  getAvailableSchemas,
  getAvailableTables,
  // Kognitos utilities
  validateKognitosConnection,
  getAvailableAutomations,
  // New unified schema builder (recommended)
  generateDataSourcePrompt,
  buildUnifiedDataContext,
};

export type { UnifiedDataContext, DataSourceContext };

