/**
 * Kognitos Connector
 * 
 * Handles introspection and data fetching from the Kognitos API
 * for automations (processes) and their runs.
 */

import type { 
  KognitosConfig, 
  DataSourceSchema, 
  KognitosAutomation,
  KognitosInputSpec,
  KognitosRun,
  KognitosParsedSchema,
  EndpointSchema
} from '../../types';

// Kognitos API base URL (can be overridden via config)
const KOGNITOS_API_BASE = 'http://localhost:8080';

/**
 * Kognitos API endpoint templates
 * Use {automationId} as placeholder for dynamic values
 */
const KOGNITOS_API_ENDPOINTS = {
  automations: 'automations?page_size=10&filter=stage+%3D+%22PUBLISHED%22',
  automationById: 'automations/{automationId}:query?stage=AUTOMATION_STAGE_PUBLISHED',
  runs: 'automations/{automationId}/runs?page_size=15&filter=stage+%3D+%22Published%22',
};

/**
 * Replace template placeholders in endpoint URLs
 */
function buildEndpoint(template: string, params: Record<string, string> = {}): string {
  let endpoint = template;
  for (const [key, value] of Object.entries(params)) {
    endpoint = endpoint.replace(`{${key}}`, encodeURIComponent(value));
  }
  return endpoint;
}

/**
 * Build the base path for Kognitos API requests
 */
function buildKognitosBasePath(config: KognitosConfig): string {
  return `api/v1/organizations/${config.organizationId}/workspaces/${config.workspaceId}`;
}

/**
 * API response types from Kognitos
 */

// Input spec from automation
interface KognitosInputSpecResponse {
  name: string;
  type?: {
    scalar_type?: string;
  };
  description?: string;
  required?: boolean;
  default?: unknown;
}

// Full automation info from list endpoint (Kognitos returns all details in list)
interface KognitosAutomationResponse {
  name: string;  // Resource path like "organizations/.../automations/id"
  display_name?: string;  // Human-readable name
  description?: string;
  english_code?: string;  // Natural language description of what automation does
  code?: string;  // The actual Python/automation code
  input_specs?: KognitosInputSpecResponse[];
  activation_state?: string;  // e.g., "AUTOMATION_ACTIVATION_STATE_ACTIVE"
  version?: string;
  latest_published_version?: string;
  create_time?: string;
  update_time?: string;
  publish_time?: string;
  author_id?: string;
  publish_user_id?: string;
  connections?: Record<string, {
    connection_id: string;
    endpoint: string;
  }>;
  artifacts?: Record<string, unknown>;
  code_mapping?: {
    entries?: Array<{
      spy_location: { start_byte: string; end_byte: string };
      english_location: { start_byte: string; end_byte: string };
    }>;
  };
}

interface KognitosRunResponse {
  id: string;
  automationId: string;
  status: string;
  startedAt?: string;
  completedAt?: string;
  error?: string;
  inputs?: Record<string, unknown>;
  outputs?: Record<string, unknown>;
}

// Response for listing automations
interface KognitosAutomationListResponse {
  automations?: KognitosAutomationResponse[];
  next_page_token?: string;
}

// Response for listing runs
interface KognitosRunListResponse {
  runs?: KognitosRunResponse[];
  items?: KognitosRunResponse[];
  data?: KognitosRunResponse[];
}

/**
 * Make an authenticated request to the Kognitos API
 */
async function kognitosRequest<T>(
  config: KognitosConfig,
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  // Build full URL with organization and workspace in path
  const basePath = buildKognitosBasePath(config);
  // Remove leading slash from endpoint if present
  const cleanEndpoint = endpoint.replace(/^\//, '');
  const url = `${KOGNITOS_API_BASE}/${basePath}/${cleanEndpoint}`;
  
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${config.apiKey}`,
      ...options.headers,
    },
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => 'Unknown error');
    throw new Error(`Kognitos API error (${response.status}): ${errorBody}`);
  }

  return response.json() as Promise<T>;
}

/**
 * Validate Kognitos connection by attempting to list processes
 */
export async function validateKognitosConnection(
  config: KognitosConfig
): Promise<{ valid: boolean; error?: string }> {
  try {
    // Try to fetch automations to validate connection
    await kognitosRequest<KognitosAutomationListResponse>(
      config,
      KOGNITOS_API_ENDPOINTS.automations
    );
    return { valid: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    
    // Provide user-friendly error messages
    if (message.includes('401') || message.includes('403')) {
      return { valid: false, error: 'Invalid API key or insufficient permissions' };
    }
    if (message.includes('404')) {
      return { valid: false, error: 'Organization or workspace not found' };
    }
    
    return { valid: false, error: message };
  }
}

/**
 * Extract the automation ID from the resource path
 * e.g., "organizations/xxx/workspaces/yyy/automations/zzz" -> "zzz"
 */
function extractAutomationId(resourcePath: string): string {
  if (!resourcePath) return '';
  const segments = resourcePath.split('/');
  return segments[segments.length - 1] || '';
}

/**
 * Fetch all automations from Kognitos
 * The list endpoint returns all detailed information, no need for second call
 */
export async function fetchAutomations(
  config: KognitosConfig
): Promise<KognitosAutomation[]> {
  // Get the list of automations (includes all details)
  const listResponse = await kognitosRequest<KognitosAutomationListResponse>(
    config,
    KOGNITOS_API_ENDPOINTS.automations
  );

  const automationsList = listResponse.automations || [];
  
  // Map all automations to our format
  let automations = automationsList.map(mapAutomationResponse);
  
  // Filter by selected automations if specified
  if (config.selectedAutomations && config.selectedAutomations.length > 0) {
    automations = automations.filter(a => config.selectedAutomations!.includes(a.id));
  }

  return automations;
}

/**
 * Fetch runs for a specific automation
 */
export async function fetchAutomationRuns(
  config: KognitosConfig,
  automationId: string
): Promise<KognitosRun[]> {
  const endpoint = buildEndpoint(KOGNITOS_API_ENDPOINTS.runs, { automationId });
  const response = await kognitosRequest<KognitosRunListResponse>(
    config,
    endpoint
  );

  // Handle different possible response shapes
  const runsList = response.runs || response.items || response.data || [];
  return runsList.map(mapRunResponse);
}

/**
 * Map API automation response to our KognitosAutomation type
 * The list endpoint returns full details including display_name, english_code, input_specs, etc.
 */
function mapAutomationResponse(automation: KognitosAutomationResponse): KognitosAutomation {
  // Extract ID from resource path (last segment)
  const id = extractAutomationId(automation.name);
  
  // Use display_name if available, otherwise fall back to ID
  const displayName = automation.display_name || id || 'Untitled Automation';
  
  return {
    id,
    name: automation.name,  // Keep full resource path
    displayName,
    description: automation.description,
    englishCode: automation.english_code,
    code: automation.code,
    inputSpecs: automation.input_specs?.map(spec => ({
      name: spec.name,
      type: mapScalarType(spec.type?.scalar_type),
      scalarType: spec.type?.scalar_type,
      description: spec.description,
      required: spec.required,
      default: spec.default,
    })),
    status: mapActivationState(automation.activation_state),
    version: automation.version,
    latestPublishedVersion: automation.latest_published_version,
    createdAt: automation.create_time || new Date().toISOString(),
    updatedAt: automation.update_time || new Date().toISOString(),
    publishedAt: automation.publish_time,
  };
}

/**
 * Map scalar type to a friendly type name
 */
function mapScalarType(scalarType?: string): string {
  if (!scalarType) return 'unknown';
  
  const typeMap: Record<string, string> = {
    'VALUE_SCALAR_TYPE_FILE': 'file',
    'VALUE_SCALAR_TYPE_STRING': 'string',
    'VALUE_SCALAR_TYPE_NUMBER': 'number',
    'VALUE_SCALAR_TYPE_BOOLEAN': 'boolean',
    'VALUE_SCALAR_TYPE_DATE': 'date',
    'VALUE_SCALAR_TYPE_DATETIME': 'datetime',
    'VALUE_SCALAR_TYPE_JSON': 'json',
    'VALUE_SCALAR_TYPE_OBJECT': 'object',
    'VALUE_SCALAR_TYPE_ARRAY': 'array',
  };
  
  if (!scalarType) return 'string';
  return typeMap[scalarType] || scalarType.replace('VALUE_SCALAR_TYPE_', '').toLowerCase();
}

/**
 * Map activation state to our status enum
 * e.g., "AUTOMATION_ACTIVATION_STATE_ACTIVE" -> "active"
 */
function mapActivationState(state?: string): KognitosAutomation['status'] {
  if (!state) return 'inactive';
  
  const stateLower = state.toLowerCase();
  if (stateLower.includes('active')) return 'active';
  if (stateLower.includes('draft')) return 'draft';
  return 'inactive';
}


/**
 * Map API run response to our KognitosRun type
 */
function mapRunResponse(run: KognitosRunResponse): KognitosRun {
  return {
    id: run.id,
    automationId: run.automationId,
    status: mapRunStatus(run.status || 'pending'),
    startedAt: run.startedAt || new Date().toISOString(),
    completedAt: run.completedAt,
    error: run.error,
    inputs: run.inputs,
    outputs: run.outputs,
  };
}

/**
 * Map automation status string to our enum
 */
/**
 * Map run status string to our enum
 */
function mapRunStatus(status: string | undefined | null): KognitosRun['status'] {
  if (!status) return 'pending';
  const statusLower = status.toLowerCase();
  if (statusLower === 'pending' || statusLower === 'queued') return 'pending';
  if (statusLower === 'running' || statusLower === 'in_progress') return 'running';
  if (statusLower === 'completed' || statusLower === 'success') return 'completed';
  if (statusLower === 'failed' || statusLower === 'error') return 'failed';
  if (statusLower === 'cancelled' || statusLower === 'canceled') return 'cancelled';
  return 'pending';
}

/**
 * Introspect Kognitos to build the schema
 */
export async function introspectKognitos(
  config: KognitosConfig
): Promise<DataSourceSchema> {
  // Fetch all automations
  const automations = await fetchAutomations(config);

  // Build the full base URL including org and workspace path
  const fullBaseUrl = `${KOGNITOS_API_BASE}/${buildKognitosBasePath(config)}`;

  // Build the parsed schema
  const parsed: KognitosParsedSchema = {
    organizationId: config.organizationId,
    workspaceId: config.workspaceId,
    automations,
    baseUrl: fullBaseUrl,
  };

  // Build raw schema as a human-readable summary
  const raw = generateKognitosRawSchema(parsed);

  return {
    raw,
    parsed: {
      baseUrl: fullBaseUrl,
      apiTitle: 'Kognitos Automation Platform',
      apiVersion: 'v1',
      endpoints: generateKognitosEndpoints(),
      kognitos: parsed,
    },
  };
}

/**
 * Generate a human-readable raw schema for Kognitos
 */
function generateKognitosRawSchema(parsed: KognitosParsedSchema): string {
  let schema = `# Kognitos Automation Platform\n\n`;
  schema += `Organization ID: ${parsed.organizationId}\n`;
  schema += `Workspace ID: ${parsed.workspaceId}\n`;
  schema += `API Base URL: ${parsed.baseUrl}\n\n`;

  schema += `## Automations (${parsed.automations.length} total)\n\n`;

  for (const automation of parsed.automations) {
    // Use display_name if available, otherwise name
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
 * Generate endpoint schemas for Kognitos API operations
 * Paths are relative to the workspace: api/v1/organizations/{orgId}/workspaces/{wsId}/
 */
function generateKognitosEndpoints(): EndpointSchema[] {
  return [
    {
      path: KOGNITOS_API_ENDPOINTS.automations,
      method: 'GET',
      summary: 'List all automations',
      description: 'Retrieve all automations in the workspace',
      parameters: [],
    },
    {
      path: 'automations/{automationId}:query',
      method: 'GET',
      summary: 'Get automation details',
      description: 'Retrieve details of a specific automation by ID',
      parameters: [
        { name: 'automationId', in: 'path', required: true, type: 'string', description: 'Automation ID' },
        { name: 'stage', in: 'query', required: false, type: 'string', description: 'Automation stage (e.g., AUTOMATION_STAGE_PUBLISHED)' },
      ],
    },
    {
      path: 'automations/{automationId}/runs',
      method: 'GET',
      summary: 'List automation runs',
      description: 'Retrieve runs for a specific automation',
      parameters: [
        { name: 'automationId', in: 'path', required: true, type: 'string', description: 'Automation ID' },
        { name: 'page_size', in: 'query', required: false, type: 'number', description: 'Number of results to return (default: 15)' },
        { name: 'filter', in: 'query', required: false, type: 'string', description: 'Filter expression (e.g., stage = "Published")' },
      ],
    },
  ];
}

/**
 * Generate a human-readable schema description for AI prompts
 */
export function generateKognitosSchemaDescription(schema: DataSourceSchema): string {
  const parsed = schema.parsed;
  const kognitos = parsed.kognitos;

  if (!kognitos) {
    return 'No Kognitos schema available.';
  }

  let description = `### Kognitos Automation Platform\n\n`;
  
  description += `**Configuration:**\n`;
  description += `- Organization ID: ${kognitos.organizationId}\n`;
  description += `- Workspace ID: ${kognitos.workspaceId}\n`;
  description += `- API Base URL: ${kognitos.baseUrl}\n\n`;

  description += `**Available Automations (${kognitos.automations.length}):**\n\n`;

  for (const automation of kognitos.automations) {
    const title = automation.displayName || automation.name;
    description += `**${title}** (ID: \`${automation.id}\`)\n`;
    description += `- Status: ${automation.status}\n`;
    if (automation.description) {
      description += `- Description: ${automation.description}\n`;
    }
    if (automation.englishCode) {
      description += `- English Code:\n\`\`\`\n${automation.englishCode}\n\`\`\`\n`;
    }
    if (automation.inputSpecs && automation.inputSpecs.length > 0) {
      description += `- **Input Parameters:**\n`;
      for (const spec of automation.inputSpecs) {
        description += `  - \`${spec.name}\``;
        if (spec.type) description += ` (${spec.type})`;
        if (spec.required) description += ` **required**`;
        if (spec.description) description += `: ${spec.description}`;
        description += '\n';
      }
    }
    if (automation.version) {
      description += `- Version: ${automation.version}\n`;
    }
    description += '\n';
  }

  const basePath = `api/v1/organizations/${kognitos.organizationId}/workspaces/${kognitos.workspaceId}`;
  
  description += `**API Base Path:**\n`;
  description += `\`${basePath}/\`\n\n`;
  
  description += `**API Endpoints:**\n\n`;
  description += `1. \`GET ${basePath}/automations\` - List all automations\n`;
  description += `2. \`GET ${basePath}/automations/{automationId}:query?stage=AUTOMATION_STAGE_PUBLISHED\` - Get automation details\n`;
  description += `3. \`GET ${basePath}/automations/{automationId}/runs?page_size=15&filter=stage+%3D+%22Published%22\` - List automation runs\n\n`;

  description += `**Authentication:**\n`;
  description += `All requests require Bearer token authentication:\n`;
  description += `- Header: \`Authorization: Bearer {your-api-key}\`\n`;

  return description;
}

/**
 * Get available automations for selection UI
 */
export async function getAvailableAutomations(
  config: KognitosConfig
): Promise<KognitosAutomation[]> {
  return fetchAutomations({
    ...config,
    selectedAutomations: undefined, // Fetch all, not filtered
  });
}

