/**
 * API Validator - Pre-flight validation for API data sources
 * 
 * This module validates data sources before code generation to:
 * 1. Detect dynamic URL parameters that need user input
 * 2. Validate that API endpoints are accessible
 * 3. Check authentication requirements
 * 4. Analyze response structures for correct data mapping
 */

import type { DataSource, RestConfig, EndpointSchema, ParsedSchema } from '../../types';

// ============================================================================
// Types
// ============================================================================

export interface ValidationResult {
  isValid: boolean;
  /** Data source is usable for code generation */
  canProceed: boolean;
  /** Issues that require user input before proceeding */
  blockers: ValidationIssue[];
  /** Issues that should be shown as warnings but don't block generation */
  warnings: ValidationIssue[];
  /** Suggestions for the user or agent */
  suggestions: string[];
  /** Detected dynamic parameters in URLs */
  dynamicParameters: DynamicParameter[];
  /** API health check result */
  apiHealthCheck?: ApiHealthCheckResult;
}

export interface ValidationIssue {
  type: 
    | 'missing_dynamic_param'
    | 'api_unreachable'
    | 'auth_required'
    | 'cors_error'
    | 'invalid_url'
    | 'unknown_response_format'
    | 'pagination_unclear'
    | 'rate_limited';
  severity: 'error' | 'warning' | 'info';
  message: string;
  field?: string;
  /** Suggested question to ask the user */
  userQuestion?: string;
  /** Technical details for debugging */
  details?: string;
}

export interface DynamicParameter {
  /** Parameter name (e.g., 'orgId', 'workspaceId') */
  name: string;
  /** Where it appears (baseUrl, endpoint path, etc.) */
  location: 'baseUrl' | 'endpoint';
  /** The endpoint path if location is 'endpoint' */
  endpointPath?: string;
  /** Whether this is required (path params are always required) */
  required: boolean;
  /** Suggested question to ask the user */
  userQuestion: string;
  /** Current value if provided */
  currentValue?: string;
}

export interface ApiHealthCheckResult {
  /** Whether the API responded */
  reachable: boolean;
  /** HTTP status code */
  statusCode?: number;
  /** Response time in ms */
  responseTimeMs?: number;
  /** Whether authentication is required */
  requiresAuth: boolean;
  /** CORS issues detected */
  hasCorsIssues: boolean;
  /** Sample response structure (for debugging) */
  sampleResponseStructure?: string;
  /** Error message if any */
  errorMessage?: string;
}

// ============================================================================
// Dynamic Parameter Detection
// ============================================================================

/**
 * Common patterns for dynamic URL parameters
 */
const DYNAMIC_PARAM_PATTERNS = [
  // {paramName} - OpenAPI/Swagger style
  /\{(\w+)\}/g,
  // :paramName - Express/Rails style
  /:(\w+)(?=\/|$|\?)/g,
  // <paramName> - Some APIs use angle brackets
  /<(\w+)>/g,
  // [paramName] - Less common but used by some
  /\[(\w+)\]/g,
];

/**
 * Parameters that are likely user-specific and need input
 */
const USER_SPECIFIC_PARAMS = [
  'orgid', 'org_id', 'organizationid', 'organization_id', 'organisation',
  'workspaceid', 'workspace_id', 'workspace',
  'tenantid', 'tenant_id', 'tenant',
  'projectid', 'project_id', 'project',
  'userid', 'user_id', 'accountid', 'account_id',
  'clientid', 'client_id', 'customer_id', 'customerid',
  'teamid', 'team_id', 'team',
  'siteid', 'site_id', 'site',
  'companyid', 'company_id', 'company',
  'instanceid', 'instance_id', 'instance',
  'regionid', 'region_id', 'region',
  'environmentid', 'environment_id', 'environment', 'env',
  'apikey', 'api_key', 'key', 'token',
  'version', 'v', 'api_version',
];

/**
 * Detect dynamic parameters in a URL
 */
export function detectDynamicParameters(
  url: string, 
  location: 'baseUrl' | 'endpoint' = 'baseUrl'
): DynamicParameter[] {
  const params: DynamicParameter[] = [];
  const seen = new Set<string>();

  for (const pattern of DYNAMIC_PARAM_PATTERNS) {
    // Reset regex state
    pattern.lastIndex = 0;
    let match;

    while ((match = pattern.exec(url)) !== null) {
      const paramName = match[1];
      const lowerName = paramName.toLowerCase();

      if (seen.has(lowerName)) continue;
      seen.add(lowerName);

      // Determine if this is a user-specific param that needs input
      const isUserSpecific = USER_SPECIFIC_PARAMS.some(p => 
        lowerName === p || lowerName.includes(p)
      );

      // Generate a user-friendly question
      const userQuestion = generateParamQuestion(paramName);

      params.push({
        name: paramName,
        location,
        required: true, // Path params are always required
        userQuestion,
        currentValue: undefined,
      });
    }
  }

  return params;
}

/**
 * Generate a user-friendly question for a parameter
 */
function generateParamQuestion(paramName: string): string {
  const lowerName = paramName.toLowerCase();

  if (lowerName.includes('org')) {
    return `What is your organization ID? (This is usually found in your account settings or URL)`;
  }
  if (lowerName.includes('workspace')) {
    return `What is your workspace ID? (Check your workspace settings or URL)`;
  }
  if (lowerName.includes('tenant')) {
    return `What is your tenant ID? (This is usually provided when you signed up)`;
  }
  if (lowerName.includes('project')) {
    return `What is your project ID?`;
  }
  if (lowerName.includes('team')) {
    return `What is your team ID?`;
  }
  if (lowerName.includes('user') || lowerName.includes('account')) {
    return `What is your user/account ID?`;
  }
  if (lowerName.includes('api') && lowerName.includes('key')) {
    return `What is your API key? (Keep this secure - it should not be exposed in client-side code)`;
  }
  if (lowerName.includes('token')) {
    return `What is your API token? (Keep this secure)`;
  }
  if (lowerName.includes('version') || lowerName === 'v') {
    return `What API version do you want to use?`;
  }
  if (lowerName.includes('region')) {
    return `What region is your account in? (e.g., us-east-1, eu-west-1)`;
  }
  if (lowerName.includes('environment') || lowerName === 'env') {
    return `What environment are you targeting? (e.g., production, staging, development)`;
  }

  // Generic fallback
  return `What value should be used for "${paramName}"?`;
}

// ============================================================================
// URL Validation and Health Check
// ============================================================================

/**
 * Perform a health check on an API endpoint
 */
export async function checkApiHealth(
  url: string,
  headers?: Record<string, string>,
  timeoutMs: number = 10000
): Promise<ApiHealthCheckResult> {
  const startTime = Date.now();

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': 'v0-clone/1.0 (API Validator)',
        'Accept': 'application/json, */*',
        ...headers,
      },
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    const responseTimeMs = Date.now() - startTime;
    const statusCode = response.status;

    // Check for auth issues
    const requiresAuth = statusCode === 401 || statusCode === 403;

    // Try to get response structure
    let sampleResponseStructure: string | undefined;
    try {
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const text = await response.text();
        // Only keep first 500 chars for the sample
        const preview = text.substring(0, 500);
        if (preview) {
          sampleResponseStructure = preview + (text.length > 500 ? '...' : '');
        }
      }
    } catch {
      // Ignore parsing errors
    }

    return {
      reachable: true,
      statusCode,
      responseTimeMs,
      requiresAuth,
      hasCorsIssues: false, // Can't detect from server-side
      sampleResponseStructure,
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    
    return {
      reachable: false,
      requiresAuth: false,
      hasCorsIssues: errorMessage.includes('CORS') || errorMessage.includes('cors'),
      errorMessage,
    };
  }
}

// ============================================================================
// Response Structure Analysis
// ============================================================================

/**
 * Analyze a sample API response to understand its structure
 */
export function analyzeResponseStructure(sample: string): {
  isArray: boolean;
  isWrapped: boolean;
  dataKey?: string;
  hasPagination: boolean;
  paginationKeys?: string[];
  suggestedExtraction?: string;
} {
  try {
    const json = JSON.parse(sample);

    // Direct array
    if (Array.isArray(json)) {
      return {
        isArray: true,
        isWrapped: false,
        hasPagination: false,
        suggestedExtraction: 'Direct array - use response directly',
      };
    }

    // Object - look for wrapped data
    if (typeof json === 'object' && json !== null) {
      const keys = Object.keys(json);
      
      // Find the data key (the one with an array)
      let dataKey: string | undefined;
      for (const key of keys) {
        if (Array.isArray(json[key])) {
          dataKey = key;
          break;
        }
      }

      // Check for pagination keys
      const paginationPatterns = [
        'page', 'pages', 'pageNumber', 'currentPage',
        'limit', 'pageSize', 'perPage', 'per_page',
        'total', 'totalCount', 'totalItems', 'count',
        'totalPages', 'pageCount',
        'offset', 'skip',
        'hasMore', 'has_more', 'hasNext', 'hasPrevious',
        'next', 'prev', 'previous',
        'cursor', 'nextCursor',
        'pagination', 'meta', 'paging',
      ];

      const foundPaginationKeys = keys.filter(k => 
        paginationPatterns.some(p => k.toLowerCase().includes(p.toLowerCase()))
      );

      const hasPagination = foundPaginationKeys.length > 0 || keys.includes('pagination') || keys.includes('meta');

      return {
        isArray: false,
        isWrapped: !!dataKey,
        dataKey,
        hasPagination,
        paginationKeys: hasPagination ? foundPaginationKeys : undefined,
        suggestedExtraction: dataKey 
          ? `Wrapped response - extract from response.${dataKey}`
          : 'Single object response',
      };
    }

    return {
      isArray: false,
      isWrapped: false,
      hasPagination: false,
      suggestedExtraction: 'Primitive value',
    };
  } catch {
    return {
      isArray: false,
      isWrapped: false,
      hasPagination: false,
      suggestedExtraction: 'Could not parse response',
    };
  }
}

// ============================================================================
// Main Validation Function
// ============================================================================

/**
 * Validate a data source before code generation
 */
export async function validateDataSource(dataSource: DataSource): Promise<ValidationResult> {
  const result: ValidationResult = {
    isValid: true,
    canProceed: true,
    blockers: [],
    warnings: [],
    suggestions: [],
    dynamicParameters: [],
  };

  if (dataSource.type !== 'rest') {
    // For now, only REST APIs are validated
    return result;
  }

  const config = dataSource.config as RestConfig;
  const schema = dataSource.schema;

  // Step 1: Check for dynamic parameters in base URL
  const baseUrl = schema?.parsed?.baseUrl || config.baseUrl || '';
  
  if (baseUrl) {
    const urlParams = detectDynamicParameters(baseUrl, 'baseUrl');
    
    for (const param of urlParams) {
      result.dynamicParameters.push(param);
      
      // If parameter hasn't been filled in, it's a blocker
      if (!param.currentValue) {
        result.blockers.push({
          type: 'missing_dynamic_param',
          severity: 'error',
          message: `The base URL contains a dynamic parameter "${param.name}" that needs to be filled in.`,
          field: param.name,
          userQuestion: param.userQuestion,
          details: `Found in URL: ${baseUrl}`,
        });
        result.canProceed = false;
      }
    }
  }

  // Step 2: Check for dynamic parameters in endpoints
  if (schema?.parsed?.endpoints) {
    for (const endpoint of schema.parsed.endpoints) {
      const endpointParams = detectDynamicParameters(endpoint.path, 'endpoint');
      
      for (const param of endpointParams) {
        param.endpointPath = endpoint.path;
        
        // Path parameters that are user-specific are noted but not blocking
        // (they will be parameters in the generated function)
        result.dynamicParameters.push(param);
      }
    }
  }

  // Step 3: Perform API health check (if we have a valid base URL)
  if (baseUrl && !result.blockers.some(b => b.type === 'missing_dynamic_param')) {
    try {
      // Try to find a simple GET endpoint to test
      const testEndpoints = schema?.parsed?.endpoints?.filter(e => 
        e.method.toUpperCase() === 'GET' && 
        !e.path.includes('{') && 
        !e.path.includes(':')
      ) || [];

      const testUrl = testEndpoints.length > 0 
        ? `${baseUrl}${testEndpoints[0].path}`
        : baseUrl;

      result.apiHealthCheck = await checkApiHealth(testUrl, config.headers);

      if (!result.apiHealthCheck.reachable) {
        result.warnings.push({
          type: 'api_unreachable',
          severity: 'warning',
          message: `Could not reach the API at ${testUrl}`,
          details: result.apiHealthCheck.errorMessage,
          userQuestion: 'Is the API server running and accessible? Are you on the correct network?',
        });
      }

      if (result.apiHealthCheck.requiresAuth) {
        result.warnings.push({
          type: 'auth_required',
          severity: 'warning',
          message: 'The API requires authentication.',
          userQuestion: 'Do you have API credentials (API key, token, etc.) that should be included?',
        });
      }

      // Analyze response structure if we got one
      if (result.apiHealthCheck.sampleResponseStructure) {
        const structureAnalysis = analyzeResponseStructure(
          result.apiHealthCheck.sampleResponseStructure
        );

        if (structureAnalysis.isWrapped && structureAnalysis.dataKey) {
          result.suggestions.push(
            `API responses are wrapped - data should be extracted from the "${structureAnalysis.dataKey}" key`
          );
        }

        if (structureAnalysis.hasPagination) {
          result.suggestions.push(
            `API responses include pagination - consider handling pagination in the UI`
          );
        }
      }
    } catch (error) {
      result.warnings.push({
        type: 'api_unreachable',
        severity: 'warning',
        message: 'Could not perform API health check',
        details: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  // Step 4: Generate suggestions based on findings
  if (result.dynamicParameters.length > 0) {
    const uniqueParams = [...new Set(result.dynamicParameters.map(p => p.name))];
    result.suggestions.push(
      `This API uses ${uniqueParams.length} dynamic parameter(s): ${uniqueParams.join(', ')}`
    );
  }

  if (schema?.parsed?.endpoints) {
    const getEndpoints = schema.parsed.endpoints.filter(e => e.method.toUpperCase() === 'GET');
    const writeEndpoints = schema.parsed.endpoints.filter(e => 
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(e.method.toUpperCase())
    );

    if (getEndpoints.length > 0 && writeEndpoints.length > 0) {
      result.suggestions.push(
        `API supports both read (${getEndpoints.length} endpoints) and write (${writeEndpoints.length} endpoints) operations`
      );
    }
  }

  result.isValid = result.blockers.length === 0;

  return result;
}

/**
 * Validate all data sources for a generation
 */
export async function validateDataSources(dataSources: DataSource[]): Promise<{
  allValid: boolean;
  canProceed: boolean;
  results: Map<string, ValidationResult>;
  aggregatedBlockers: ValidationIssue[];
  aggregatedWarnings: ValidationIssue[];
  questionsForUser: string[];
}> {
  const results = new Map<string, ValidationResult>();
  const aggregatedBlockers: ValidationIssue[] = [];
  const aggregatedWarnings: ValidationIssue[] = [];
  const questionsForUser: string[] = [];

  for (const ds of dataSources) {
    const result = await validateDataSource(ds);
    results.set(ds.id, result);

    // Aggregate blockers with data source context
    for (const blocker of result.blockers) {
      aggregatedBlockers.push({
        ...blocker,
        message: `[${ds.name}] ${blocker.message}`,
      });
      if (blocker.userQuestion) {
        questionsForUser.push(`For ${ds.name}: ${blocker.userQuestion}`);
      }
    }

    // Aggregate warnings
    for (const warning of result.warnings) {
      aggregatedWarnings.push({
        ...warning,
        message: `[${ds.name}] ${warning.message}`,
      });
    }
  }

  return {
    allValid: aggregatedBlockers.length === 0,
    canProceed: !aggregatedBlockers.some(b => b.severity === 'error'),
    results,
    aggregatedBlockers,
    aggregatedWarnings,
    questionsForUser,
  };
}

// ============================================================================
// URL Parameter Replacement
// ============================================================================

/**
 * Replace dynamic parameters in a URL with provided values
 */
export function replaceUrlParameters(
  url: string, 
  values: Record<string, string>
): string {
  let result = url;

  for (const [name, value] of Object.entries(values)) {
    // Replace all patterns
    result = result.replace(new RegExp(`\\{${name}\\}`, 'gi'), value);
    result = result.replace(new RegExp(`:${name}(?=\\/|$|\\?)`, 'gi'), value);
    result = result.replace(new RegExp(`<${name}>`, 'gi'), value);
    result = result.replace(new RegExp(`\\[${name}\\]`, 'gi'), value);
  }

  return result;
}

/**
 * Create a user-friendly summary of validation issues
 */
export function formatValidationSummary(
  results: Map<string, ValidationResult>,
  dataSources: DataSource[]
): string {
  const lines: string[] = [];

  for (const ds of dataSources) {
    const result = results.get(ds.id);
    if (!result) continue;

    if (!result.canProceed) {
      lines.push(`\n❌ **${ds.name}** - Cannot proceed without additional information:`);
      for (const blocker of result.blockers) {
        lines.push(`   • ${blocker.message}`);
        if (blocker.userQuestion) {
          lines.push(`     → ${blocker.userQuestion}`);
        }
      }
    } else if (result.warnings.length > 0) {
      lines.push(`\n⚠️ **${ds.name}** - Warnings:`);
      for (const warning of result.warnings) {
        lines.push(`   • ${warning.message}`);
      }
    } else {
      lines.push(`\n✅ **${ds.name}** - Ready to use`);
    }

    if (result.suggestions.length > 0) {
      lines.push(`   Suggestions:`);
      for (const suggestion of result.suggestions) {
        lines.push(`   💡 ${suggestion}`);
      }
    }
  }

  return lines.join('\n');
}

