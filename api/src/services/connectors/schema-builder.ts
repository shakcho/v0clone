/**
 * Schema Builder - Creates a unified, structured context for AI code generation
 * 
 * This module transforms various data source types (REST, GraphQL, PostgreSQL)
 * into a consistent, AI-friendly format that scales to any number of data sources.
 */

import type { 
  DataSource, 
  DataSourceSchema, 
  RestConfig, 
  GraphQLConfig, 
  PostgreSQLConfig,
  EndpointSchema,
  TypeSchema,
  TableSchema,
  ParsedSchema,
  DataSourceDynamicParam,
} from '../../types';

// ============================================================================
// Unified Data Source Context
// ============================================================================

export interface UnifiedDataContext {
  /** Summary of all available data sources */
  summary: string;
  /** List of all data sources with their capabilities */
  sources: DataSourceContext[];
  /** All TypeScript interfaces needed for the app */
  typeDefinitions: string;
  /** API client template code */
  apiClientTemplate: string;
}

/** PostgreSQL connection parameters for code generation */
export interface PostgreSQLConnectionParams {
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  ssl?: boolean;
}

export interface DataSourceContext {
  name: string;
  type: 'rest' | 'graphql' | 'postgresql' | 'kognitos';
  description?: string;
  /** Base URL for API calls */
  baseUrl?: string;
  /** PostgreSQL connection parameters (for code generation) */
  postgresqlParams?: PostgreSQLConnectionParams;
  /** Available operations/endpoints */
  operations: OperationContext[];
  /** Entity types from this source */
  entities: EntityContext[];
  /** Dynamic parameters that need user input */
  dynamicParameters?: DataSourceDynamicParam[];
  /** Whether there are unresolved parameters that block generation */
  hasBlockingIssues?: boolean;
  /** Validation warnings to show */
  validationWarnings?: string[];
}

export interface OperationContext {
  /** Unique identifier for this operation (e.g., "getUsers", "getCocktails") */
  id: string;
  /** HTTP method or operation type */
  method: string;
  /** Endpoint path (for REST) or operation name (for GraphQL/SQL) */
  path: string;
  /** Full URL for API calls */
  fullUrl?: string;
  /** Human-readable description */
  description?: string;
  /** Parameters */
  parameters: ParameterContext[];
  /** Return type name */
  returnType?: string;
  /** Response structure info - helps with data extraction */
  responseStructure?: ResponseStructureContext;
  /** Example usage */
  example?: string;
}

export interface ResponseStructureContext {
  /** Whether the response is wrapped in an object */
  isWrapped: boolean;
  /** The key that contains the data array (e.g., "data", "items", "results", "drinks") */
  dataKey?: string;
  /** Whether pagination info is included in the response */
  hasPagination: boolean;
  /** Keys for pagination metadata */
  paginationKeys?: string[];
  /** The shape of the response object (for documentation) */
  responseShape?: string;
  /** Item type name if response is an array */
  itemType?: string;
}

export interface ParameterContext {
  name: string;
  type: string;
  required: boolean;
  location: 'path' | 'query' | 'body' | 'header';
  description?: string;
}

export interface EntityContext {
  name: string;
  description?: string;
  fields: FieldContext[];
}

export interface FieldContext {
  name: string;
  type: string;
  nullable: boolean;
  description?: string;
}

// ============================================================================
// Main Builder Function
// ============================================================================

/**
 * Build a unified data context from multiple data sources
 */
export function buildUnifiedDataContext(dataSources: DataSource[]): UnifiedDataContext {
  const sources: DataSourceContext[] = [];
  const allEntities: EntityContext[] = [];

  for (const ds of dataSources) {
    if (!ds.schema) continue;
    
    const context = buildDataSourceContext(ds);
    sources.push(context);
    allEntities.push(...context.entities);
  }

  return {
    summary: buildSummary(sources),
    sources,
    typeDefinitions: buildTypeDefinitions(allEntities),
    apiClientTemplate: buildApiClientTemplate(sources),
  };
}

/**
 * Build context for a single data source
 */
function buildDataSourceContext(dataSource: DataSource): DataSourceContext {
  const { schema, config, name, description, type } = dataSource;
  
  if (!schema) {
    return {
      name,
      type,
      description,
      operations: [],
      entities: [],
    };
  }

  switch (type) {
    case 'rest':
      return buildRestContext(name, description, config as RestConfig, schema);
    case 'graphql':
      return buildGraphQLContext(name, description, config as GraphQLConfig, schema);
    case 'postgresql':
      return buildPostgreSQLContext(name, description, config as PostgreSQLConfig, schema);
    default:
      return { name, type, description, operations: [], entities: [] };
  }
}

// ============================================================================
// REST API Context Builder
// ============================================================================

function buildRestContext(
  name: string,
  description: string | undefined,
  config: RestConfig,
  schema: DataSourceSchema
): DataSourceContext {
  const { parsed } = schema;
  
  // Determine base URL
  const baseUrl = parsed.baseUrl || config.baseUrl || deriveBaseUrl(config.specUrl || config.docsUrl || '');
  
  const operations: OperationContext[] = [];
  const entities: EntityContext[] = [];
  const validationWarnings: string[] = [];

  // Check for dynamic parameters
  const dynamicParams = parsed.dynamicParameters;
  const hasBlockingIssues = parsed.hasUnresolvedParams || false;

  if (dynamicParams && dynamicParams.length > 0) {
    const baseUrlParams = dynamicParams.filter(p => p.location === 'baseUrl');
    if (baseUrlParams.length > 0) {
      validationWarnings.push(
        `⚠️ BASE URL CONTAINS DYNAMIC PARAMETERS: ${baseUrlParams.map(p => p.name).join(', ')}`
      );
      validationWarnings.push(
        `   These must be filled in before the API can be used!`
      );
      for (const param of baseUrlParams) {
        validationWarnings.push(`   - ${param.name}: ${param.userQuestion}`);
      }
    }
  }

  // Build operations from endpoints
  if (parsed.endpoints) {
    for (const endpoint of parsed.endpoints) {
      operations.push(buildRestOperation(endpoint, baseUrl));
    }
  }

  // Build entities from types
  if (parsed.types) {
    for (const type of parsed.types) {
      entities.push(buildEntityFromType(type));
    }
  }

  return {
    name,
    type: 'rest',
    description,
    baseUrl,
    operations,
    entities,
    dynamicParameters: dynamicParams,
    hasBlockingIssues,
    validationWarnings: validationWarnings.length > 0 ? validationWarnings : undefined,
  };
}

function buildRestOperation(endpoint: EndpointSchema, baseUrl?: string): OperationContext {
  const operationId = generateOperationId(endpoint.method, endpoint.path);
  const fullUrl = baseUrl ? `${baseUrl}${endpoint.path}` : endpoint.path;

  const parameters: ParameterContext[] = (endpoint.parameters || []).map(p => ({
    name: p.name,
    type: p.type,
    required: p.required,
    location: p.in as 'path' | 'query' | 'body' | 'header',
    description: p.description,
  }));

  // Analyze response structure
  const responseStructure = analyzeResponseStructure(endpoint.responses?.['200'] || endpoint.responses?.['201']);

  return {
    id: operationId,
    method: endpoint.method,
    path: endpoint.path,
    fullUrl,
    description: endpoint.summary || endpoint.description,
    parameters,
    returnType: endpoint.responses?.['200']?.name,
    responseStructure,
    example: `await api.${operationId}(${parameters.filter(p => p.required).map(p => p.name).join(', ')})`,
  };
}

/**
 * Analyze response schema to understand the structure
 * Detects wrapped responses, pagination, and data keys
 */
function analyzeResponseStructure(responseType?: TypeSchema): ResponseStructureContext | undefined {
  if (!responseType) {
    return undefined;
  }

  // If it's directly an array type
  if (responseType.type === 'array') {
    return {
      isWrapped: false,
      hasPagination: false,
      itemType: responseType.items?.name,
    };
  }

  // If it's an object, look for array properties and pagination
  if (responseType.type === 'object' && responseType.properties) {
    const props = responseType.properties;
    const propNames = Object.keys(props);
    
    // Common data array keys (in priority order)
    const dataKeyPriority = ['data', 'items', 'results', 'records', 'list', 'content'];
    
    // Common pagination keys
    const paginationKeyPatterns = [
      'page', 'pageNumber', 'currentPage',
      'limit', 'pageSize', 'perPage', 'per_page',
      'total', 'totalCount', 'totalItems', 'total_count', 'totalRecords',
      'totalPages', 'pageCount', 'total_pages',
      'offset', 'skip',
      'hasMore', 'has_more', 'hasNext', 'hasPrevious',
      'nextPage', 'prevPage', 'next', 'prev', 'previous',
      'nextCursor', 'cursor', 'next_cursor',
      'pagination', 'meta', 'metadata', '_meta', 'paging'
    ];
    
    // Find the data key (array property)
    let dataKey: string | undefined;
    let itemType: string | undefined;
    
    // First try priority data keys
    for (const key of dataKeyPriority) {
      if (props[key] && (props[key].type === 'array' || props[key].type?.includes('[]'))) {
        dataKey = key;
        break;
      }
    }
    
    // If not found, look for any array property
    if (!dataKey) {
      for (const [name, prop] of Object.entries(props)) {
        if (prop.type === 'array' || prop.type?.includes('[]')) {
          dataKey = name;
          break;
        }
      }
    }
    
    // Find pagination keys
    const foundPaginationKeys = propNames.filter(name => 
      paginationKeyPatterns.some(pattern => 
        name.toLowerCase() === pattern.toLowerCase() ||
        name.toLowerCase().includes(pattern.toLowerCase())
      )
    );
    
    const hasPagination = foundPaginationKeys.length > 0;
    
    // Build response shape description
    const shapeProps: string[] = [];
    for (const [name, prop] of Object.entries(props)) {
      if (name === dataKey) {
        shapeProps.push(`${name}: ${itemType || 'Item'}[]`);
      } else if (foundPaginationKeys.includes(name)) {
        shapeProps.push(`${name}: ${prop.type || 'unknown'} // pagination`);
      } else {
        shapeProps.push(`${name}: ${prop.type || 'unknown'}`);
      }
    }
    
    const responseShape = `{ ${shapeProps.join(', ')} }`;
    
    if (dataKey || hasPagination) {
      return {
        isWrapped: true,
        dataKey,
        hasPagination,
        paginationKeys: foundPaginationKeys.length > 0 ? foundPaginationKeys : undefined,
        responseShape,
        itemType,
      };
    }
  }
  
  return undefined;
}

// ============================================================================
// GraphQL Context Builder
// ============================================================================

function buildGraphQLContext(
  name: string,
  description: string | undefined,
  config: GraphQLConfig,
  schema: DataSourceSchema
): DataSourceContext {
  const { parsed } = schema;
  const operations: OperationContext[] = [];
  const entities: EntityContext[] = [];

  // For GraphQL, types are both operations (Query, Mutation) and entities
  if (parsed.types) {
    for (const type of parsed.types) {
      if (type.name === 'Query' || type.name === 'Mutation') {
        // These are operations
        if (type.properties) {
          for (const [opName, prop] of Object.entries(type.properties)) {
            operations.push({
              id: opName,
              method: type.name === 'Query' ? 'QUERY' : 'MUTATION',
              path: opName,
              description: prop.description,
              parameters: [], // Would need to parse arguments
              returnType: prop.type,
            });
          }
        }
      } else {
        entities.push(buildEntityFromType(type));
      }
    }
  }

  return {
    name,
    type: 'graphql',
    description,
    baseUrl: config.endpoint,
    operations,
    entities,
  };
}

// ============================================================================
// PostgreSQL Context Builder
// ============================================================================

function buildPostgreSQLContext(
  name: string,
  description: string | undefined,
  config: PostgreSQLConfig,
  schema: DataSourceSchema
): DataSourceContext {
  const { parsed } = schema;
  const operations: OperationContext[] = [];
  const entities: EntityContext[] = [];

  // Build entities from tables
  if (parsed.tables) {
    for (const table of parsed.tables) {
      entities.push(buildEntityFromTable(table));
      
      // Generate CRUD operations for each table
      const tableName = table.name;
      const entityName = pascalCase(tableName);
      
      operations.push(
        {
          id: `get${entityName}s`,
          method: 'SELECT',
          path: tableName,
          description: `Get all ${tableName} records`,
          parameters: [],
          returnType: `${entityName}[]`,
        },
        {
          id: `get${entityName}ById`,
          method: 'SELECT',
          path: `${tableName}/:id`,
          description: `Get a single ${tableName} by ID`,
          parameters: [{ name: 'id', type: 'string', required: true, location: 'path' }],
          returnType: entityName,
        },
        {
          id: `create${entityName}`,
          method: 'INSERT',
          path: tableName,
          description: `Create a new ${tableName}`,
          parameters: [{ name: 'data', type: `Create${entityName}Input`, required: true, location: 'body' }],
          returnType: entityName,
        },
        {
          id: `update${entityName}`,
          method: 'UPDATE',
          path: `${tableName}/:id`,
          description: `Update a ${tableName}`,
          parameters: [
            { name: 'id', type: 'string', required: true, location: 'path' },
            { name: 'data', type: `Update${entityName}Input`, required: true, location: 'body' },
          ],
          returnType: entityName,
        },
        {
          id: `delete${entityName}`,
          method: 'DELETE',
          path: `${tableName}/:id`,
          description: `Delete a ${tableName}`,
          parameters: [{ name: 'id', type: 'string', required: true, location: 'path' }],
          returnType: 'boolean',
        }
      );
    }
  }

  return {
    name,
    type: 'postgresql',
    description,
    postgresqlParams: {
      host: config.host,
      port: config.port,
      database: config.database,
      username: config.username,
      password: config.password,
      ssl: config.ssl,
    },
    operations,
    entities,
  };
}

function buildEntityFromTable(table: TableSchema): EntityContext {
  return {
    name: pascalCase(table.name),
    fields: table.columns.map(col => ({
      name: col.name,
      type: mapSqlTypeToTs(col.type),
      nullable: col.nullable,
    })),
  };
}

// ============================================================================
// Helper Functions
// ============================================================================

function buildEntityFromType(type: TypeSchema): EntityContext {
  const fields: FieldContext[] = [];
  
  if (type.properties) {
    for (const [name, prop] of Object.entries(type.properties)) {
      fields.push({
        name,
        type: prop.type,
        nullable: prop.nullable || false,
        description: prop.description,
      });
    }
  }

  return {
    name: type.name,
    description: undefined,
    fields,
  };
}

function generateOperationId(method: string, path: string): string {
  // Convert "/cocktails/{id}" to "getCocktailById"
  const cleanPath = path
    .replace(/^\//, '')
    .replace(/\{(\w+)\}/g, 'By$1')
    .split('/')
    .map((part, i) => i === 0 ? part : pascalCase(part))
    .join('');

  const prefix = {
    GET: 'get',
    POST: 'create',
    PUT: 'update',
    PATCH: 'update',
    DELETE: 'delete',
  }[method.toUpperCase()] || method.toLowerCase();

  return `${prefix}${pascalCase(cleanPath)}`;
}

function pascalCase(str: string): string {
  return str
    .replace(/[-_](.)/g, (_, c) => c.toUpperCase())
    .replace(/^(.)/, (_, c) => c.toUpperCase());
}

function camelCase(str: string): string {
  return str
    .replace(/[-_](.)/g, (_, c) => c.toUpperCase())
    .replace(/^(.)/, (_, c) => c.toLowerCase());
}

function mapSqlTypeToTs(sqlType: string): string {
  const lower = sqlType.toLowerCase();
  if (lower.includes('int') || lower.includes('numeric') || lower.includes('decimal') || lower.includes('float') || lower.includes('double')) {
    return 'number';
  }
  if (lower.includes('bool')) {
    return 'boolean';
  }
  if (lower.includes('json')) {
    return 'Record<string, unknown>';
  }
  if (lower.includes('timestamp') || lower.includes('date')) {
    return 'string'; // ISO date string
  }
  return 'string';
}

function deriveBaseUrl(url: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    let path = parsed.pathname;
    path = path.replace(/\/(docs|swagger|openapi|api-docs|redoc)\/?.*$/i, '');
    path = path.replace(/\/(swagger\.json|openapi\.json)$/i, '');
    if (path.includes('/api')) {
      const apiIndex = path.indexOf('/api');
      path = path.substring(0, apiIndex + 4);
    }
    return `${parsed.protocol}//${parsed.host}${path}`.replace(/\/$/, '');
  } catch {
    return url;
  }
}

// ============================================================================
// Output Builders - Generate AI-friendly text
// ============================================================================

function buildSummary(sources: DataSourceContext[]): string {
  if (sources.length === 0) {
    return 'No data sources available.';
  }

  const lines = [`You have access to ${sources.length} data source(s):`];
  
  for (const source of sources) {
    const opCount = source.operations.length;
    const entityCount = source.entities.length;
    lines.push(`- **${source.name}** (${source.type}): ${opCount} operations, ${entityCount} types`);
    if (source.baseUrl) {
      lines.push(`  Base URL: ${source.baseUrl}`);
    }
  }

  return lines.join('\n');
}

function buildTypeDefinitions(entities: EntityContext[]): string {
  const lines: string[] = ['// Auto-generated TypeScript interfaces from data sources\n'];

  for (const entity of entities) {
    lines.push(`export interface ${entity.name} {`);
    for (const field of entity.fields) {
      const optional = field.nullable ? '?' : '';
      const comment = field.description ? ` // ${field.description}` : '';
      lines.push(`  ${field.name}${optional}: ${field.type};${comment}`);
    }
    lines.push('}\n');
  }

  return lines.join('\n');
}

function buildApiClientTemplate(sources: DataSourceContext[]): string {
  // Collect all known data keys from response structures
  const knownDataKeys = new Set<string>();
  for (const source of sources) {
    for (const op of source.operations) {
      if (op.responseStructure?.dataKey) {
        knownDataKeys.add(op.responseStructure.dataKey);
      }
    }
  }
  
  // Build the extractArray helper with known keys
  const knownKeysArray = Array.from(knownDataKeys);
  const knownKeysChecks = knownKeysArray.map(key => 
    `    if (Array.isArray(obj.${key})) return obj.${key};`
  ).join('\n');
  
  const lines: string[] = [
    '// Auto-generated API client from data sources',
    '// Use these functions to interact with your data sources\n',
    '// Response type for paginated endpoints',
    'export interface PaginatedResponse<T> {',
    '  data: T[];',
    '  pagination?: {',
    '    page?: number;',
    '    limit?: number;',
    '    total?: number;',
    '    totalPages?: number;',
    '    hasMore?: boolean;',
    '  };',
    '}\n',
    '// IMPORTANT: Helper function to extract arrays from various API response formats',
    '// This handles wrapped responses like { data: [...] }, { items: [...] }, { drinks: [...] }, etc.',
    'function extractArray<T>(response: unknown, expectedKey?: string): T[] {',
    '  // If response is already an array, return it directly',
    '  if (Array.isArray(response)) return response;',
    '  ',
    '  if (response && typeof response === "object") {',
    '    const obj = response as Record<string, unknown>;',
    '    ',
    '    // If we know the expected key, try it first',
    '    if (expectedKey && Array.isArray(obj[expectedKey])) {',
    '      return obj[expectedKey];',
    '    }',
    '    ',
    '    // Try common response wrapper keys in priority order',
    '    if (Array.isArray(obj.data)) return obj.data;',
    '    if (Array.isArray(obj.items)) return obj.items;',
    '    if (Array.isArray(obj.results)) return obj.results;',
    '    if (Array.isArray(obj.records)) return obj.records;',
    '    if (Array.isArray(obj.content)) return obj.content;',
    '    if (Array.isArray(obj.list)) return obj.list;',
    ...(knownKeysChecks ? [knownKeysChecks] : []),
    '    ',
    '    // Fallback: Check for domain-specific keys (any array value)',
    '    for (const [key, value] of Object.entries(obj)) {',
    '      if (Array.isArray(value)) {',
    '        console.log(`extractArray: Found array in response.${key}`);',
    '        return value;',
    '      }',
    '    }',
    '  }',
    '  console.warn("extractArray: Could not find array in response", response);',
    '  return [];',
    '}\n',
    '// Helper to extract pagination info from response',
    'function extractPagination(response: unknown): PaginatedResponse<unknown>["pagination"] | undefined {',
    '  if (!response || typeof response !== "object") return undefined;',
    '  const obj = response as Record<string, unknown>;',
    '  ',
    '  // Check for nested pagination object',
    '  if (obj.pagination && typeof obj.pagination === "object") {',
    '    return obj.pagination as PaginatedResponse<unknown>["pagination"];',
    '  }',
    '  if (obj.meta && typeof obj.meta === "object") {',
    '    return obj.meta as PaginatedResponse<unknown>["pagination"];',
    '  }',
    '  if (obj.paging && typeof obj.paging === "object") {',
    '    return obj.paging as PaginatedResponse<unknown>["pagination"];',
    '  }',
    '  ',
    '  // Check for flat pagination fields',
    '  const page = obj.page ?? obj.pageNumber ?? obj.currentPage;',
    '  const limit = obj.limit ?? obj.pageSize ?? obj.perPage ?? obj.per_page;',
    '  const total = obj.total ?? obj.totalCount ?? obj.totalItems ?? obj.total_count;',
    '  const totalPages = obj.totalPages ?? obj.pageCount ?? obj.total_pages;',
    '  const hasMore = obj.hasMore ?? obj.has_more ?? obj.hasNext;',
    '  ',
    '  if (page !== undefined || total !== undefined || hasMore !== undefined) {',
    '    return {',
    '      page: typeof page === "number" ? page : undefined,',
    '      limit: typeof limit === "number" ? limit : undefined,',
    '      total: typeof total === "number" ? total : undefined,',
    '      totalPages: typeof totalPages === "number" ? totalPages : undefined,',
    '      hasMore: typeof hasMore === "boolean" ? hasMore : undefined,',
    '    };',
    '  }',
    '  return undefined;',
    '}\n',
  ];

  for (const source of sources) {
    if (source.type === 'rest' && source.baseUrl) {
      lines.push(`// === ${source.name} ===`);
      lines.push(`const ${camelCase(source.name)}BaseUrl = "${source.baseUrl}";\n`);

      for (const op of source.operations) {
        const params = op.parameters.map(p => `${p.name}: ${p.type}`).join(', ');
        const pathParams = op.parameters.filter(p => p.location === 'path');
        const queryParams = op.parameters.filter(p => p.location === 'query');
        
        let urlExpr = `\`\${${camelCase(source.name)}BaseUrl}${op.path}\``;
        // Replace path params
        for (const p of pathParams) {
          urlExpr = urlExpr.replace(`{${p.name}}`, `\${${p.name}}`);
        }

        // Check if return type is an array
        const returnType = op.returnType || 'unknown';
        const isArrayReturn = returnType.endsWith('[]');
        const rs = op.responseStructure;
        
        // Generate appropriate return type
        let funcReturnType = returnType;
        if (isArrayReturn && rs?.hasPagination) {
          const itemType = returnType.slice(0, -2);
          funcReturnType = `PaginatedResponse<${itemType}>`;
        }
        
        lines.push(`export async function ${op.id}(${params}): Promise<${funcReturnType}> {`);
        
        if (queryParams.length > 0) {
          lines.push(`  const params = new URLSearchParams();`);
          for (const p of queryParams) {
            if (p.required) {
              lines.push(`  params.append('${p.name}', String(${p.name}));`);
            } else {
              lines.push(`  if (${p.name} !== undefined) params.append('${p.name}', String(${p.name}));`);
            }
          }
          lines.push(`  const url = ${urlExpr} + '?' + params.toString();`);
          lines.push(`  const response = await fetch(url);`);
        } else {
          lines.push(`  const response = await fetch(${urlExpr});`);
        }
        
        lines.push(`  if (!response.ok) throw new Error(\`HTTP \${response.status}\`);`);
        lines.push(`  const json = await response.json();`);
        lines.push(`  console.log("API ${op.id} response:", json); // Debug logging`);
        
        if (isArrayReturn) {
          const itemType = returnType.slice(0, -2); // Remove [] from type
          
          if (rs?.hasPagination) {
            // Return both data and pagination info
            if (rs.dataKey) {
              lines.push(`  // Response is wrapped - extract from "${rs.dataKey}" key`);
              lines.push(`  const data = extractArray<${itemType}>(json, "${rs.dataKey}");`);
            } else {
              lines.push(`  // Response is wrapped - extract array`);
              lines.push(`  const data = extractArray<${itemType}>(json);`);
            }
            lines.push(`  const pagination = extractPagination(json);`);
            lines.push(`  return { data, pagination };`);
          } else if (rs?.isWrapped && rs?.dataKey) {
            // Just extract from known key
            lines.push(`  // Response is wrapped in "${rs.dataKey}" - extract it`);
            lines.push(`  return extractArray<${itemType}>(json, "${rs.dataKey}");`);
          } else {
            // Generic extraction
            lines.push(`  return extractArray<${itemType}>(json);`);
          }
        } else {
          lines.push(`  return json;`);
        }
        lines.push(`}\n`);
      }
    } else if (source.type === 'graphql' && source.baseUrl) {
      lines.push(`// === ${source.name} (GraphQL) ===`);
      lines.push(`const ${camelCase(source.name)}Endpoint = "${source.baseUrl}";\n`);
      lines.push(`async function graphqlQuery<T>(query: string, variables?: Record<string, unknown>): Promise<T> {`);
      lines.push(`  const response = await fetch(\`\${${camelCase(source.name)}Endpoint}\`, {`);
      lines.push(`    method: 'POST',`);
      lines.push(`    headers: { 'Content-Type': 'application/json' },`);
      lines.push(`    body: JSON.stringify({ query, variables }),`);
      lines.push(`  });`);
      lines.push(`  const result = await response.json();`);
      lines.push(`  console.log("GraphQL response:", result); // Debug logging`);
      lines.push(`  if (result.errors) throw new Error(result.errors[0].message);`);
      lines.push(`  return result.data;`);
      lines.push(`}\n`);
    }
  }

  return lines.join('\n');
}

// ============================================================================
// Main Export - Generate prompt-ready context
// ============================================================================

/**
 * Generate a clean, structured prompt section for data sources
 */
export function generateDataSourcePrompt(dataSources: DataSource[]): string {
  if (dataSources.length === 0) {
    return '';
  }

  const context = buildUnifiedDataContext(dataSources);
  
  const sections: string[] = [];

  // CRITICAL: Check for blocking issues first
  const sourcesWithIssues = context.sources.filter(s => s.hasBlockingIssues);
  if (sourcesWithIssues.length > 0) {
    sections.push('## ⚠️ ATTENTION: User Input Required Before Code Generation\n');
    sections.push('The following data sources have dynamic URL parameters that need user input:');
    sections.push('');
    
    for (const source of sourcesWithIssues) {
      sections.push(`### ${source.name}`);
      if (source.dynamicParameters) {
        const baseUrlParams = source.dynamicParameters.filter(p => p.location === 'baseUrl');
        for (const param of baseUrlParams) {
          sections.push(`- **${param.name}**: ${param.userQuestion}`);
        }
      }
      sections.push('');
    }
    
    sections.push('**INSTRUCTION**: Before generating any code, you MUST ask the user for these values.');
    sections.push('Do NOT proceed with code generation using undefined, null, or placeholder values.');
    sections.push('');
    sections.push('---');
    sections.push('');
  }

  // Show validation warnings
  const sourcesWithWarnings = context.sources.filter(s => s.validationWarnings && s.validationWarnings.length > 0);
  if (sourcesWithWarnings.length > 0) {
    sections.push('## Validation Warnings\n');
    for (const source of sourcesWithWarnings) {
      sections.push(`### ${source.name}:`);
      for (const warning of source.validationWarnings || []) {
        sections.push(warning);
      }
      sections.push('');
    }
  }

  sections.push('## Available Data Sources\n');
  sections.push(context.summary);
  sections.push('');

  // Add details for each source
  for (const source of context.sources) {
    sections.push(`### ${source.name} (${source.type.toUpperCase()})`);
    if (source.description) {
      sections.push(source.description);
    }
    if (source.baseUrl) {
      sections.push(`**Base URL:** \`${source.baseUrl}\``);
    }
    sections.push('');

    // Operations table
    if (source.operations.length > 0) {
      sections.push('**Available Operations:**\n');
      sections.push('| Function | Method | Path | Response Structure |');
      sections.push('|----------|--------|------|-------------------|');
      for (const op of source.operations.slice(0, 20)) { // Limit to 20 for prompt size
        let responseInfo = 'direct';
        if (op.responseStructure) {
          if (op.responseStructure.isWrapped && op.responseStructure.dataKey) {
            responseInfo = `wrapped: extract \`${op.responseStructure.dataKey}\``;
            if (op.responseStructure.hasPagination) {
              responseInfo += ' (paginated)';
            }
          } else if (!op.responseStructure.isWrapped) {
            responseInfo = 'array';
          }
        }
        sections.push(`| \`${op.id}\` | ${op.method} | \`${op.path}\` | ${responseInfo} |`);
      }
      if (source.operations.length > 20) {
        sections.push(`\n*...and ${source.operations.length - 20} more operations*`);
      }
      sections.push('');
      
      // Add detailed response structure info for wrapped/paginated responses
      const wrappedOps = source.operations.filter(op => op.responseStructure?.isWrapped);
      if (wrappedOps.length > 0) {
        sections.push('**Response Structure Details:**');
        sections.push('');
        sections.push('IMPORTANT: These endpoints return wrapped responses. You MUST extract the data correctly:');
        sections.push('');
        for (const op of wrappedOps.slice(0, 10)) {
          const rs = op.responseStructure!;
          sections.push(`- **${op.id}** (${op.method} ${op.path}):`);
          if (rs.responseShape) {
            sections.push(`  - Response shape: \`${rs.responseShape}\``);
          }
          if (rs.dataKey) {
            sections.push(`  - Data array key: \`${rs.dataKey}\` - use \`response.${rs.dataKey}\` to get the array`);
          }
          if (rs.hasPagination && rs.paginationKeys) {
            sections.push(`  - Pagination keys: ${rs.paginationKeys.map(k => `\`${k}\``).join(', ')}`);
          }
          sections.push('');
        }
      }
    }

    // Entities
    if (source.entities.length > 0) {
      sections.push('**Data Types:**');
      for (const entity of source.entities.slice(0, 10)) { // Limit for prompt size
        const fields = entity.fields.map(f => `${f.name}: ${f.type}`).join(', ');
        sections.push(`- \`${entity.name}\`: { ${fields.slice(0, 100)}${fields.length > 100 ? '...' : ''} }`);
      }
      if (source.entities.length > 10) {
        sections.push(`*...and ${source.entities.length - 10} more types*`);
      }
      sections.push('');
    }
  }

  // Add PostgreSQL environment variables section
  const postgresqlSources = context.sources.filter(s => s.type === 'postgresql' && s.postgresqlParams);
  if (postgresqlSources.length > 0) {
    sections.push('## ⚠️ CRITICAL: PostgreSQL Environment Variables');
    sections.push('');
    sections.push('When generating `.env.local` or any environment configuration, you MUST use the EXACT values below.');
    sections.push('**DO NOT use placeholder values** like `user`, `password`, `localhost`, `5432`, `mydb`.');
    sections.push('');
    sections.push('### Required .env.local Content:');
    sections.push('');
    sections.push('```env');
    for (const source of postgresqlSources) {
      const params = source.postgresqlParams!;
      // Use a prefix based on source name for multiple databases
      const prefix = postgresqlSources.length > 1 
        ? source.name.toUpperCase().replace(/[^A-Z0-9]/g, '_') + '_'
        : '';
      
      // Build POSTGRES_URL for @vercel/postgres
      const sslParam = params.ssl ? '?sslmode=require' : '';
      const connectionUrl = `postgres://${params.username}:${params.password}@${params.host}:${params.port}/${params.database}${sslParam}`;
      
      sections.push(`# ${source.name} database connection`);
      sections.push(`${prefix}POSTGRES_URL=${connectionUrl}`);
      sections.push('');
    }
    sections.push('```');
    sections.push('');
    sections.push('### IMPORTANT:');
    sections.push('- Copy the EXACT POSTGRES_URL value above into your `.env.local` file');
    sections.push('- @vercel/postgres automatically reads POSTGRES_URL from environment');
    sections.push('- Never expose connection credentials in client-side code');
    sections.push('- Use `import { sql } from "@vercel/postgres"` for database queries');
    sections.push('');
  }

  // Add usage instructions
  sections.push('## API Usage Instructions');
  sections.push('');
  sections.push('### CRITICAL: lib/api.ts Requirements');
  sections.push('1. Use the EXACT base URL shown above (copy-paste it)');
  sections.push('2. Include the `extractArray<T>()` helper function to handle various response formats');
  sections.push('3. Each fetch function must:');
  sections.push('   - Check `response.ok` and throw on error');
  sections.push('   - Parse JSON with `response.json()`');
  sections.push('   - Use `extractArray()` for array responses (handles { data: [...] }, { items: [...] }, etc.)');
  sections.push('   - Add console.log for debugging');
  sections.push('4. Return type must be `Promise<Type[]>` for list endpoints, never undefined');
  sections.push('');
  sections.push('### CRITICAL: Component Requirements');
  sections.push('1. Add `"use client"` directive at top of client components');
  sections.push('2. Initialize: `const [data, setData] = useState<Type[]>([])` - empty array, not undefined');
  sections.push('3. Initialize: `const [isLoading, setIsLoading] = useState(true)` - start TRUE');
  sections.push('4. Always set `isLoading = false` in finally block');
  sections.push('5. Check states in order: loading → error → empty → render');
  sections.push('');
  sections.push('### DO NOT:');
  sections.push('- Add api_key, authentication, or parameters not listed above');
  sections.push('- Use placeholder URLs - use the EXACT base URLs shown');
  sections.push('- Assume response format - use extractArray helper');
  sections.push('');

  // Add type definitions preview
  if (context.typeDefinitions.length > 0) {
    sections.push('## Suggested Type Definitions\n');
    sections.push('```typescript');
    sections.push(context.typeDefinitions.slice(0, 2000)); // Limit size
    sections.push('```\n');
  }

  return sections.join('\n');
}

