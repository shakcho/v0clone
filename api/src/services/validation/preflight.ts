/**
 * Preflight Validation Service
 * 
 * This service runs BEFORE any code generation to ensure:
 * 1. All required user inputs are provided (dynamic URL parameters, API keys, etc.)
 * 2. The relevant API endpoints for the user's task are identified (via LLM analysis)
 * 3. Those specific endpoints are tested and return data
 * 4. The response format is understood
 * 
 * If any issues are found, it returns an "interrupt" that must be resolved
 * before code generation can proceed.
 */

import { anthropic } from '@ai-sdk/anthropic';
import { generateText } from 'ai';
import type { DataSource, RestConfig, EndpointSchema } from '../../types';
import { detectDynamicParameters, checkApiHealth, analyzeResponseStructure } from './api-validator';
import { logger } from '../../lib/logger';
import { logAgentPrompt, logAgentResponse } from '../agents/agent-logger';

const MODEL = 'claude-sonnet-4-5-20250929';
const AGENT_NAME = 'PreflightValidation';
const log = logger.child({ scope: 'preflight' });

// ============================================================================
// Types
// ============================================================================

/**
 * A question that needs to be answered by the user before proceeding
 */
export interface PreflightQuestion {
  id: string;
  dataSourceId: string;
  dataSourceName: string;
  type: 'base_url' | 'dynamic_param' | 'parameter' | 'auth' | 'confirmation';
  /** The parameter name (for parameter/base_url type questions) */
  paramName?: string;
  /** Human-readable question */
  question: string;
  /** Additional context/help text */
  helpText?: string;
  /** Input type hint */
  inputType: 'text' | 'password' | 'select';
  /** For select type - available options */
  options?: string[];
  /** Whether this is required */
  required: boolean;
  /** Default value if any */
  defaultValue?: string;
}

/**
 * Result of an API test call
 */
export interface ApiTestResult {
  dataSourceId: string;
  dataSourceName: string;
  endpoint: string;
  success: boolean;
  statusCode?: number;
  responseTimeMs?: number;
  /** Sample data received (truncated) */
  sampleData?: unknown;
  /** Number of items if array response */
  itemCount?: number;
  /** Error message if failed */
  errorMessage?: string;
  /** Whether auth is required */
  requiresAuth?: boolean;
}

/**
 * The result of preflight validation
 */
export interface PreflightResult {
  /** Whether all checks passed and we can proceed */
  canProceed: boolean;
  
  /** If false, this contains the interrupt data */
  interrupt?: PreflightInterrupt;
  
  /** API test results (even if successful, for logging) */
  apiTests: ApiTestResult[];
  
  /** Resolved parameter values (to be used in code generation) */
  resolvedParameters: Record<string, Record<string, string>>;
  
  /** Endpoints identified as relevant to the user's request */
  relevantEndpoints?: RelevantEndpoint[];
}

/**
 * An interrupt that requires user input before proceeding
 */
export interface PreflightInterrupt {
  /** Type of interrupt */
  type: 'user_input_required' | 'api_error' | 'auth_required';
  
  /** Human-readable message explaining what's needed */
  message: string;
  
  /** Questions that need to be answered */
  questions: PreflightQuestion[];
  
  /** Summary of issues found */
  issues: string[];
}

/**
 * Options for running preflight validation
 */
export interface PreflightOptions {
  /** Data sources to validate */
  dataSources: DataSource[];
  
  /** User-provided parameter values (from previous interrupt) */
  parameterValues?: Record<string, Record<string, string>>;
  
  /** The user's prompt (to understand which endpoints might be needed) */
  userPrompt: string;
  
  /** Whether to test API calls */
  testApiCalls?: boolean;
}

/**
 * An identified endpoint that's relevant to the user's task
 */
export interface RelevantEndpoint {
  dataSourceId: string;
  dataSourceName: string;
  endpoint: EndpointSchema;
  /** Full URL with base URL */
  fullUrl: string;
  /** Why this endpoint was selected */
  reason: string;
  /** Dynamic parameters in this endpoint's path */
  dynamicParams: string[];
  /** Resolved URL after parameter replacement */
  resolvedUrl?: string;
}

// ============================================================================
// Endpoint Analysis Agent (LLM-based)
// ============================================================================

/**
 * Response from the Endpoint Analysis Agent
 */
interface EndpointAnalysisResult {
  /** Endpoints identified as needed for the task */
  endpoints: {
    /** Data source ID */
    dataSourceId: string;
    /** The endpoint path (e.g., /api/v1/automations) */
    path: string;
    /** HTTP method */
    method: string;
    /** Why this endpoint is needed */
    reason: string;
    /** Whether this is the primary endpoint to test for validation */
    isPrimaryEndpoint?: boolean;
    /** Root-level parameters that CANNOT be derived from other API calls */
    requiredParameters: {
      name: string;
      description: string;
      /** A user-friendly question to ask for this parameter */
      questionForUser: string;
    }[];
  }[];
  /** The primary endpoint path to use for API validation */
  primaryEndpointForValidation?: string;
  /** Any clarifying questions the agent has */
  clarifyingQuestions?: string[];
  /** Overall analysis summary */
  summary: string;
}

/**
 * Build a concise schema summary for the LLM
 */
function buildSchemaContext(dataSources: DataSource[]): string {
  const parts: string[] = [];
  
  for (const ds of dataSources) {
    if (ds.type !== 'rest') continue;
    
    const config = ds.config as RestConfig;
    const baseUrl = ds.schema?.parsed?.baseUrl || config.baseUrl || '';
    const endpoints = ds.schema?.parsed?.endpoints || [];
    
    if (endpoints.length === 0) continue;
    
    parts.push(`## Data Source: ${ds.name} (ID: ${ds.id})`);
    parts.push(`Base URL: ${baseUrl}`);
    parts.push(`\nAvailable Endpoints:`);
    
    for (const ep of endpoints) {
      const params = ep.parameters?.map(p => `${p.name}${p.required ? '*' : ''}`).join(', ') || '';
      parts.push(`- ${ep.method.toUpperCase()} ${ep.path}${params ? ` (params: ${params})` : ''}`);
      if (ep.summary) parts.push(`  Summary: ${ep.summary}`);
      if (ep.description && ep.description !== ep.summary) {
        parts.push(`  Description: ${ep.description.slice(0, 100)}${ep.description.length > 100 ? '...' : ''}`);
      }
    }
    parts.push('');
  }
  
  return parts.join('\n');
}

/**
 * Endpoint Analysis Agent
 * 
 * Uses LLM to analyze the user's request and API schema to determine
 * which endpoints are needed and what parameters are required.
 */
export async function analyzeRequiredEndpoints(
  userPrompt: string,
  dataSources: DataSource[]
): Promise<EndpointAnalysisResult> {
  log.info({ promptPreview: userPrompt.slice(0, 100) }, 'Analyzing which endpoints are needed');
  
  const schemaContext = buildSchemaContext(dataSources);
  
  const systemPrompt = `You are an API Analysis Agent. Your job is to analyze a user's request and determine which API endpoints are needed to fulfill it.

Given:
1. A user's request describing what they want to build
2. Available API endpoints from one or more data sources

You must:
1. Identify which specific endpoints are needed to get the data for the user's request
2. Identify ONLY the "root-level" path parameters that CANNOT be derived from other API calls
3. For validation, identify ONE primary list endpoint to test (not all endpoints)

## CRITICAL: Understanding Required vs Derivable Parameters

**ROOT-LEVEL PARAMETERS (REQUIRED - user must provide):**
These are "scope" or "tenant" parameters that appear in ALL or MOST endpoints and cannot be obtained from any API call:
- {organization}, {orgId}, {org} → User's organization - REQUIRED
- {workspace}, {workspaceId}, {ws} → User's workspace - REQUIRED  
- {tenant}, {tenantId} → User's tenant - REQUIRED
- {account}, {accountId} → User's account - REQUIRED
- {project}, {projectId} → User's project - REQUIRED

**DERIVABLE PARAMETERS (NOT REQUIRED - obtained from list endpoints):**
These are resource IDs that can be obtained by calling a list endpoint first:
- {id} in /cocktails/{id} → Get from /cocktails list first
- {userId} in /users/{userId} → Get from /users list first
- {api_key} in /api_keys/{api_key} → Get from /api_keys list first
- Any {resourceId} where there's a corresponding list endpoint

## Example Analysis:

API has:
- GET /api/v1/organizations/{org}/workspaces/{ws}/api_keys
- GET /api/v1/organizations/{org}/workspaces/{ws}/api_keys/{api_key}

Analysis:
- {org} and {ws} → REQUIRED (appear in all endpoints, cannot be derived)
- {api_key} → NOT required (can be derived from the list endpoint)
- Primary endpoint to test: GET /api/v1/organizations/{org}/workspaces/{ws}/api_keys

API has:
- GET /v1/cocktails
- GET /v1/cocktails/{id}

Analysis:
- No required parameters (all endpoints are accessible)
- {id} → NOT required (derived from /cocktails list)
- Primary endpoint to test: GET /v1/cocktails

## Response Format:

{
  "endpoints": [
    {
      "dataSourceId": "the-data-source-id",
      "path": "/api/v1/organizations/{org}/workspaces/{ws}/api_keys",
      "method": "GET",
      "reason": "To fetch the list of API keys",
      "isPrimaryEndpoint": true,
      "requiredParameters": [
        {
          "name": "org",
          "description": "Your organization identifier",
          "questionForUser": "What is your Organization ID? You can find this in your account settings or URL."
        },
        {
          "name": "ws",
          "description": "Your workspace identifier", 
          "questionForUser": "What is your Workspace ID? Check your workspace settings."
        }
      ]
    },
    {
      "dataSourceId": "the-data-source-id",
      "path": "/api/v1/organizations/{org}/workspaces/{ws}/api_keys/{api_key}",
      "method": "GET",
      "reason": "To fetch details of a specific API key",
      "isPrimaryEndpoint": false,
      "requiredParameters": []
    }
  ],
  "primaryEndpointForValidation": "/api/v1/organizations/{org}/workspaces/{ws}/api_keys",
  "clarifyingQuestions": [],
  "summary": "Need org and workspace IDs to access the API. Individual api_key IDs will be fetched from the list."
}

REMEMBER:
- Only include parameters in requiredParameters if they CANNOT be derived from another endpoint
- Mark ONE endpoint as isPrimaryEndpoint: true for validation
- Query params (key, apiKey, limit, page, etc.) are NEVER required - they're configured or optional`;

  const userMessage = `User Request: ${userPrompt}

Available APIs:
${schemaContext}

Analyze which endpoints are needed and what parameters are required.`;

  try {
    const startTime = Date.now();
    
    // Log prompts being sent to LLM
    logAgentPrompt({
      projectId: 'preflight-validation',
      agentName: AGENT_NAME,
      systemPrompt,
      userPrompt: userMessage,
    }).catch(() => {});
    
    const result = await generateText({
      model: anthropic(MODEL),
      system: systemPrompt,
      prompt: userMessage,
      temperature: 0.1, // Low temperature for consistent analysis
    });
    
    const elapsed = Date.now() - startTime;
    log.info({ durationSec: (elapsed / 1000).toFixed(1) }, 'Endpoint analysis complete');
    
    // Log response
    logAgentResponse({
      projectId: 'preflight-validation',
      agentName: AGENT_NAME,
      response: result.text,
      durationMs: elapsed,
    }).catch(() => {});
    
    // Parse the JSON response
    const text = result.text.trim();
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    
    if (!jsonMatch) {
      log.error({ response: text.slice(0, 500) }, 'Failed to parse JSON from response');
      throw new Error('Failed to parse endpoint analysis response');
    }
    
    const analysis = JSON.parse(jsonMatch[0]) as EndpointAnalysisResult;
    
    // Filter out parameters that shouldn't require user input
    // These are query params, auth tokens, or derivable resource IDs
    const alwaysIgnoredParams = new Set([
      'key', 'apikey', 'api_key', 'apiKey', 'token', 'access_token', 'accessToken',
      'limit', 'offset', 'page', 'pageSize', 'page_size', 'per_page', 'perPage',
      'sort', 'order', 'orderBy', 'order_by', 'sortBy', 'sort_by',
      'filter', 'search', 'query', 'q',
      'category', 'type', 'status', 'format',
    ]);
    
    // These are typically resource IDs that can be derived from list endpoints
    const derivableParams = new Set([
      'id', 'api_key', 'apiKey', 'api_key_id',
      'userId', 'user_id', 'user',
      'itemId', 'item_id', 'item',
      'recordId', 'record_id', 'record',
      'resourceId', 'resource_id', 'resource',
    ]);
    
    // These are root-level scope params that can NEVER be derived
    const rootLevelParams = new Set([
      'organization', 'org', 'orgId', 'org_id', 'organizationId', 'organization_id',
      'workspace', 'ws', 'workspaceId', 'workspace_id',
      'tenant', 'tenantId', 'tenant_id',
      'account', 'accountId', 'account_id',
      'project', 'projectId', 'project_id',
      'team', 'teamId', 'team_id',
    ]);
    
    for (const ep of analysis.endpoints) {
      const originalCount = ep.requiredParameters.length;
      ep.requiredParameters = ep.requiredParameters.filter(p => {
        const nameLower = p.name.toLowerCase();
        const isPathParam = ep.path.includes(`{${p.name}}`) || ep.path.includes(`:${p.name}`);
        
        // Always ignore non-path params like query params
        if (!isPathParam) {
          log.debug({ param: p.name }, 'Filtered out non-path parameter');
          return false;
        }
        
        // Always ignore auth/pagination params even if in path (rare but possible)
        if (alwaysIgnoredParams.has(nameLower) || alwaysIgnoredParams.has(p.name)) {
          log.debug({ param: p.name }, 'Filtered out ignored parameter');
          return false;
        }
        
        // Keep root-level params - these are always required
        if (rootLevelParams.has(p.name) || rootLevelParams.has(nameLower)) {
          return true;
        }
        
        // Filter out derivable params (like {id}) - these come from list endpoints
        if (derivableParams.has(p.name) || derivableParams.has(nameLower)) {
          log.debug({ param: p.name }, 'Filtered out derivable parameter');
          return false;
        }
        
        // Default: keep the parameter if it's in the path
        return true;
      });
      
      if (originalCount !== ep.requiredParameters.length) {
        log.debug({ filtered: originalCount - ep.requiredParameters.length, path: ep.path }, 'Filtered parameters');
      }
    }
    
    // Identify the primary endpoint for validation (prefer list endpoints without derivable params)
    const primaryEndpoint = analysis.endpoints.find(ep => ep.isPrimaryEndpoint) ||
      analysis.endpoints.find(ep => !ep.path.includes('{id}') && ep.method.toUpperCase() === 'GET') ||
      analysis.endpoints[0];
    
    if (primaryEndpoint) {
      analysis.primaryEndpointForValidation = primaryEndpoint.path;
      log.info({ method: primaryEndpoint.method, path: primaryEndpoint.path }, 'Primary endpoint for validation');
    }
    
    log.info({
      count: analysis.endpoints.length,
      endpoints: analysis.endpoints.map(ep => ({
        method: ep.method,
        path: ep.path,
        reason: ep.reason,
        requiredParams: ep.requiredParameters.map(p => p.name),
      })),
    }, 'Identified endpoints');
    
    return analysis;
  } catch (error) {
    log.error({ err: error }, 'Error during endpoint analysis');
    throw error;
  }
}

/**
 * Convert endpoint analysis results to RelevantEndpoint format for validation
 */
export function convertAnalysisToEndpoints(
  analysis: EndpointAnalysisResult,
  dataSources: DataSource[]
): RelevantEndpoint[] {
  const relevantEndpoints: RelevantEndpoint[] = [];
  
  for (const ep of analysis.endpoints) {
    const ds = dataSources.find(d => d.id === ep.dataSourceId);
    if (!ds) {
      log.warn({ dataSourceId: ep.dataSourceId }, 'Data source not found');
      continue;
    }
    
    const config = ds.config as RestConfig;
    const baseUrl = ds.schema?.parsed?.baseUrl || config.baseUrl || '';
    
    // Find the matching endpoint in the schema
    const endpoints = ds.schema?.parsed?.endpoints || [];
    const schemaEndpoint = endpoints.find(e => 
      e.path === ep.path && e.method.toUpperCase() === ep.method.toUpperCase()
    );
    
    if (!schemaEndpoint) {
      log.warn({ method: ep.method, path: ep.path }, 'Endpoint not found in schema');
      // Create a minimal endpoint schema
      relevantEndpoints.push({
        dataSourceId: ds.id,
        dataSourceName: ds.name,
        endpoint: {
          path: ep.path,
          method: ep.method,
          summary: ep.reason,
        },
        fullUrl: `${baseUrl}${ep.path}`,
        reason: ep.reason,
        dynamicParams: ep.requiredParameters.map(p => p.name),
      });
    } else {
      relevantEndpoints.push({
        dataSourceId: ds.id,
        dataSourceName: ds.name,
        endpoint: schemaEndpoint,
        fullUrl: `${baseUrl}${schemaEndpoint.path}`,
        reason: ep.reason,
        dynamicParams: ep.requiredParameters.map(p => p.name),
      });
    }
  }
  
  return relevantEndpoints;
}

/**
 * Legacy function for backward compatibility - now uses LLM-based analysis
 * @deprecated Use analyzeRequiredEndpoints instead
 */
export async function findRelevantEndpoints(
  userPrompt: string,
  dataSources: DataSource[]
): Promise<RelevantEndpoint[]> {
  const analysis = await analyzeRequiredEndpoints(userPrompt, dataSources);
  return convertAnalysisToEndpoints(analysis, dataSources);
}

// ============================================================================
// Main Preflight Function
// ============================================================================

/**
 * Run preflight validation before code generation
 * 
 * This function:
 * 1. Checks all data sources for required user inputs
 * 2. Applies any previously provided parameter values
 * 3. Tests API connectivity
 * 4. Returns an interrupt if user input is needed
 */
export async function runPreflight(options: PreflightOptions): Promise<PreflightResult> {
  const { dataSources, parameterValues = {}, userPrompt, testApiCalls = true } = options;
  
  const questions: PreflightQuestion[] = [];
  const issues: string[] = [];
  const apiTests: ApiTestResult[] = [];
  const resolvedParameters: Record<string, Record<string, string>> = {};

  log.info({ count: dataSources.length }, 'Starting validation');

  for (const ds of dataSources) {
    if (ds.type !== 'rest') continue;

    const config = ds.config as RestConfig;
    const dsParamValues = parameterValues[ds.id] || {};
    resolvedParameters[ds.id] = { ...dsParamValues };

    // ========================================================================
    // Step 1: Check for dynamic parameters in base URL
    // ========================================================================
    
    let baseUrl = ds.schema?.parsed?.baseUrl || config.baseUrl || '';
    
    if (baseUrl) {
      const dynamicParams = detectDynamicParameters(baseUrl, 'baseUrl');
      
      for (const param of dynamicParams) {
        // Check if user already provided this value
        const providedValue = dsParamValues[param.name];
        
        if (providedValue) {
          // Replace in the URL
          baseUrl = replaceParameter(baseUrl, param.name, providedValue);
          resolvedParameters[ds.id][param.name] = providedValue;
          log.debug({ dataSource: ds.name, param: param.name, value: providedValue }, 'Parameter resolved');
        } else {
          // Need to ask user
          questions.push({
            id: `${ds.id}:${param.name}`,
            dataSourceId: ds.id,
            dataSourceName: ds.name,
            type: 'parameter',
            paramName: param.name,
            question: param.userQuestion,
            helpText: `This parameter is required in the API URL: ${baseUrl}`,
            inputType: param.name.toLowerCase().includes('key') || 
                       param.name.toLowerCase().includes('token') || 
                       param.name.toLowerCase().includes('secret') 
                       ? 'password' : 'text',
            required: true,
          });
          issues.push(`${ds.name}: Missing required parameter "${param.name}"`);
          log.debug({ dataSource: ds.name, param: param.name }, 'Missing parameter');
        }
      }
    }

    // ========================================================================
    // Step 2: Check for authentication requirements
    // ========================================================================
    
    // Check if headers contain placeholder auth values
    if (config.headers) {
      for (const [headerName, headerValue] of Object.entries(config.headers)) {
        const lowerName = headerName.toLowerCase();
        const isAuthHeader = lowerName.includes('authorization') || 
                             lowerName.includes('api-key') || 
                             lowerName.includes('x-api-key') ||
                             lowerName.includes('token');
        
        if (isAuthHeader) {
          // Check if value looks like a placeholder
          const isPlaceholder = !headerValue || 
                                headerValue.includes('YOUR_') || 
                                headerValue.includes('your_') ||
                                headerValue.includes('<') ||
                                headerValue.includes('{') ||
                                headerValue === 'Bearer ' ||
                                headerValue.length < 10;
          
          if (isPlaceholder) {
            const paramKey = `header:${headerName}`;
            const providedValue = dsParamValues[paramKey];
            
            if (providedValue) {
              resolvedParameters[ds.id][paramKey] = providedValue;
            } else {
              questions.push({
                id: `${ds.id}:${paramKey}`,
                dataSourceId: ds.id,
                dataSourceName: ds.name,
                type: 'auth',
                paramName: headerName,
                question: `What is the value for the ${headerName} header?`,
                helpText: 'This appears to be an authentication header that needs a valid value.',
                inputType: 'password',
                required: true,
              });
              issues.push(`${ds.name}: Authentication header "${headerName}" needs a valid value`);
            }
          }
        }
      }
    }
  }

  // ========================================================================
  // Step 3: If we have unresolved questions (base URL params), return interrupt
  // ========================================================================
  
  if (questions.length > 0) {
    log.info({ questions: questions.length }, 'Returning interrupt with questions');
    
    return {
      canProceed: false,
      interrupt: {
        type: 'user_input_required',
        message: `Before I can generate code, I need some additional information about your API${dataSources.length > 1 ? 's' : ''}.`,
        questions,
        issues,
      },
      apiTests: [],
      resolvedParameters,
    };
  }

  // ========================================================================
  // Step 4: ENDPOINT ANALYSIS AGENT - LLM determines which endpoints are needed
  // This is the first "agent" in our multi-agent flow
  // ========================================================================
  
  log.info('=== ENDPOINT ANALYSIS AGENT ===');
  
  let endpointAnalysis: Awaited<ReturnType<typeof analyzeRequiredEndpoints>> | null = null;
  let relevantEndpoints: RelevantEndpoint[] = [];
  
  try {
    // Call the LLM to analyze which endpoints are needed
    endpointAnalysis = await analyzeRequiredEndpoints(userPrompt, dataSources);
    relevantEndpoints = convertAnalysisToEndpoints(endpointAnalysis, dataSources);
    
    // If the agent has clarifying questions, we should interrupt
    if (endpointAnalysis.clarifyingQuestions && endpointAnalysis.clarifyingQuestions.length > 0) {
      log.info('Agent has clarifying questions for the user');
      for (const q of endpointAnalysis.clarifyingQuestions) {
        questions.push({
          id: `clarification:${Date.now()}`,
          dataSourceId: '',
          dataSourceName: 'General',
          type: 'confirmation',
          question: q,
          inputType: 'text',
          required: true,
        });
        issues.push(`Clarification needed: ${q}`);
      }
    }
    
    // Add questions for any required parameters identified by the agent
    for (const ep of endpointAnalysis.endpoints) {
      const dsParams = resolvedParameters[ep.dataSourceId] || {};
      
      for (const param of ep.requiredParameters) {
        // Check if user already provided this value
        const providedValue = dsParams[param.name];
        
        if (!providedValue) {
          questions.push({
            id: `${ep.dataSourceId}:${param.name}`,
            dataSourceId: ep.dataSourceId,
            dataSourceName: dataSources.find(d => d.id === ep.dataSourceId)?.name || 'Unknown',
            type: 'parameter',
            paramName: param.name,
            question: param.questionForUser,
            helpText: param.description,
            inputType: param.name.toLowerCase().includes('key') || 
                       param.name.toLowerCase().includes('token') || 
                       param.name.toLowerCase().includes('secret') 
                       ? 'password' : 'text',
            required: true,
          });
          issues.push(`${ep.path}: Requires parameter "${param.name}"`);
        } else {
          // Mark parameter as resolved
          if (!resolvedParameters[ep.dataSourceId]) {
            resolvedParameters[ep.dataSourceId] = {};
          }
          resolvedParameters[ep.dataSourceId][param.name] = providedValue;
        }
      }
    }
    
  } catch (error) {
    log.error({ err: error }, 'Endpoint analysis agent failed');
    // Fall back to basic endpoint detection
    log.info('Falling back to basic endpoint detection');
    
    for (const ds of dataSources) {
      if (ds.type !== 'rest') continue;
      
      const config = ds.config as RestConfig;
      const baseUrl = ds.schema?.parsed?.baseUrl || config.baseUrl || '';
      const endpoints = ds.schema?.parsed?.endpoints || [];
      
      // Just pick the first GET endpoint as fallback
      const fallbackEndpoint = endpoints.find(e => 
        e.method.toUpperCase() === 'GET'
      );
      
      if (fallbackEndpoint) {
        relevantEndpoints.push({
          dataSourceId: ds.id,
          dataSourceName: ds.name,
          endpoint: fallbackEndpoint,
          fullUrl: `${baseUrl}${fallbackEndpoint.path}`,
          reason: 'Fallback - first GET endpoint',
          dynamicParams: [],
        });
      }
    }
  }
  
  if (relevantEndpoints.length === 0) {
    log.warn('No relevant endpoints identified for the user request');
  } else {
    log.info({ count: relevantEndpoints.length }, 'Identified relevant endpoints');
  }
  
  // If the agent identified missing parameters, interrupt now
  if (questions.length > 0) {
    log.info({ questions: questions.length }, 'Agent requires parameters from user');
    return {
      canProceed: false,
      interrupt: {
        type: 'user_input_required',
        message: endpointAnalysis?.summary || 'I need some information before I can proceed:',
        questions,
        issues,
      },
      apiTests: [],
      resolvedParameters,
      relevantEndpoints,
    };
  }

  // ========================================================================
  // Step 5: Apply resolved parameters to endpoint URLs
  // (Parameter collection was done by the Endpoint Analysis Agent in step 4)
  // ========================================================================
  
  for (const re of relevantEndpoints) {
    const dsParams = resolvedParameters[re.dataSourceId] || {};
    
    // Apply resolved parameters to the URL
    for (const paramName of re.dynamicParams) {
      const providedValue = dsParams[paramName];
      if (providedValue) {
        re.resolvedUrl = replaceParameter(re.resolvedUrl || re.fullUrl, paramName, providedValue);
      }
    }
  }

  // ========================================================================
  // Step 6: Test API connectivity (only if all params resolved)
  // ========================================================================
  
  if (testApiCalls) {
    for (const ds of dataSources) {
      if (ds.type !== 'rest') continue;

      const config = ds.config as RestConfig;
      let baseUrl = ds.schema?.parsed?.baseUrl || config.baseUrl || '';
      
      // Apply resolved parameters to the URL
      const dsParams = resolvedParameters[ds.id] || {};
      for (const [paramName, paramValue] of Object.entries(dsParams)) {
        if (!paramName.startsWith('header:')) {
          baseUrl = replaceParameter(baseUrl, paramName, paramValue);
        }
      }

      // CRITICAL: Validate base URL before proceeding
      if (!baseUrl || baseUrl.trim() === '') {
        log.warn({ dataSource: ds.name }, 'No base URL configured');
        questions.push({
          id: `${ds.id}:base_url_missing`,
          dataSourceId: ds.id,
          dataSourceName: ds.name,
          type: 'base_url',
          paramName: 'baseUrl',
          question: 'What is the base URL for this API?',
          helpText: 'Please provide the complete API base URL (e.g., https://api.example.com/v1)',
          inputType: 'text',
          required: true,
        });
        issues.push(`${ds.name}: Base URL is not configured`);
        continue;
      }

      // Validate URL format
      if (!baseUrl.startsWith('http://') && !baseUrl.startsWith('https://')) {
        log.warn({ dataSource: ds.name, baseUrl }, 'Invalid base URL format');
        questions.push({
          id: `${ds.id}:base_url_invalid`,
          dataSourceId: ds.id,
          dataSourceName: ds.name,
          type: 'base_url',
          paramName: 'baseUrl',
          question: `The base URL "${baseUrl}" appears invalid. What is the correct URL?`,
          helpText: 'The URL should start with http:// or https://',
          inputType: 'text',
          required: true,
          defaultValue: `https://${baseUrl}`,
        });
        issues.push(`${ds.name}: Invalid base URL format - must start with http:// or https://`);
        continue;
      }

      // Check if URL still contains unresolved template parameters
      const unresolvedParamMatch = baseUrl.match(/\{(\w+)\}|:(\w+)(?=\/|$)/);
      if (unresolvedParamMatch) {
        const paramName = unresolvedParamMatch[1] || unresolvedParamMatch[2];
        log.warn({ dataSource: ds.name, param: paramName }, 'URL contains unresolved parameter');
        questions.push({
          id: `${ds.id}:${paramName}`,
          dataSourceId: ds.id,
          dataSourceName: ds.name,
          type: 'parameter',
          paramName: paramName,
          question: `What is the value for "${paramName}"?`,
          helpText: `The API URL contains {${paramName}} which needs to be replaced with an actual value.`,
          inputType: 'text',
          required: true,
        });
        issues.push(`${ds.name}: URL parameter "${paramName}" is not resolved`);
        continue;
      }
    }

    // ========================================================================
    // Step 4b: If there are URL-related questions, return interrupt NOW
    // Don't proceed to API testing with invalid URLs
    // ========================================================================
    
    if (questions.length > 0) {
      log.info({ questions: questions.length }, 'URL validation failed');
      return {
        canProceed: false,
        interrupt: {
          type: 'user_input_required',
          message: 'There are issues with the API configuration that need to be resolved:',
          questions,
          issues,
        },
        apiTests: [],
        resolvedParameters,
        relevantEndpoints,
      };
    }

    // ========================================================================
    // Step 6b: Test ONLY the PRIMARY endpoint (not all endpoints)
    // This validates the API is working without making unnecessary calls
    // ========================================================================
    
    // Find the primary endpoint to test (list endpoint without derivable params)
    const primaryEndpoint = relevantEndpoints.find(re => {
      // Prefer endpoints that don't have {id} or similar derivable params
      const hasDeriavbleParams = re.endpoint.path.includes('{id}') || 
                                  re.endpoint.path.includes('/{api_key}') ||
                                  re.endpoint.path.includes('/{userId}');
      return !hasDeriavbleParams && re.endpoint.method.toUpperCase() === 'GET';
    }) || relevantEndpoints[0];
    
    if (!primaryEndpoint) {
      log.info('No primary endpoint found for validation, skipping API test');
    } else {
      const re = primaryEndpoint;
      const ds = dataSources.find(d => d.id === re.dataSourceId);
      
      if (ds) {
        const config = ds.config as RestConfig;
        
        // Build resolved URL
        let testUrl = re.resolvedUrl || re.fullUrl;
        const dsParams = resolvedParameters[re.dataSourceId] || {};
        
        // Apply any remaining parameters
        for (const [paramName, paramValue] of Object.entries(dsParams)) {
          if (!paramName.startsWith('header:')) {
            testUrl = replaceParameter(testUrl, paramName, paramValue);
          }
        }

        // Make sure base URL is applied
        if (!testUrl.startsWith('http')) {
          const baseUrl = ds.schema?.parsed?.baseUrl || config.baseUrl || '';
          testUrl = `${baseUrl}${testUrl}`;
        }

        // Skip if URL still has unresolved parameters
        if (testUrl.includes('{') || /:([a-zA-Z]\w*)(?=\/|$)/.test(testUrl)) {
          log.debug({ url: testUrl }, 'Cannot test - still has unresolved parameters');
        } else {
          log.info({ method: re.endpoint.method, url: testUrl }, 'Testing PRIMARY endpoint');

          try {
            // Build headers with resolved auth values
            const headers: Record<string, string> = { ...config.headers };
            for (const [paramName, paramValue] of Object.entries(dsParams)) {
              if (paramName.startsWith('header:')) {
                const headerName = paramName.replace('header:', '');
                headers[headerName] = paramValue;
              }
            }

            const healthCheck = await checkApiHealth(testUrl, headers, 15000);
            
            const testResult: ApiTestResult = {
              dataSourceId: ds.id,
              dataSourceName: ds.name,
              endpoint: testUrl,
              success: healthCheck.reachable && !healthCheck.requiresAuth,
              statusCode: healthCheck.statusCode,
              responseTimeMs: healthCheck.responseTimeMs,
              requiresAuth: healthCheck.requiresAuth,
              errorMessage: healthCheck.errorMessage,
            };

            // Analyze response if we got one
            if (healthCheck.sampleResponseStructure) {
              const responseAnalysis = analyzeResponseStructure(healthCheck.sampleResponseStructure);
              if (responseAnalysis.isArray || responseAnalysis.isWrapped) {
                try {
                  const parsed = JSON.parse(healthCheck.sampleResponseStructure);
                  const dataArray = responseAnalysis.dataKey 
                    ? parsed[responseAnalysis.dataKey] 
                    : (Array.isArray(parsed) ? parsed : null);
                  
                  if (dataArray && Array.isArray(dataArray)) {
                    testResult.itemCount = dataArray.length;
                    testResult.sampleData = dataArray.slice(0, 2); // First 2 items
                  }
                } catch {
                  // Ignore parse errors
                }
              }
            }

            apiTests.push(testResult);

            if (!testResult.success) {
              if (healthCheck.requiresAuth) {
                questions.push({
                  id: `${ds.id}:auth_required`,
                  dataSourceId: ds.id,
                  dataSourceName: ds.name,
                  type: 'auth',
                  question: 'This API requires authentication. Do you have API credentials (API key, token, etc.)?',
                  helpText: `The API at ${testUrl} returned a ${healthCheck.statusCode} status.`,
                  inputType: 'text',
                  required: true,
                });
                issues.push(`${ds.name}: API requires authentication (HTTP ${healthCheck.statusCode})`);
              } else if (healthCheck.errorMessage) {
                issues.push(`${ds.name}: API error - ${healthCheck.errorMessage}`);
              }
            } else {
              log.info({ dataSource: ds.name, itemCount: testResult.itemCount || 0 }, 'API test successful');
            }
          } catch (error) {
            const errorMsg = error instanceof Error ? error.message : 'Unknown error';
            apiTests.push({
              dataSourceId: ds.id,
              dataSourceName: ds.name,
              endpoint: testUrl,
              success: false,
              errorMessage: errorMsg,
            });
            issues.push(`${ds.name}: Failed to reach API - ${errorMsg}`);
          }
        }
      }
    }
  }

  // ========================================================================
  // Step 7: Check if any API tests failed critically
  // ========================================================================
  
  if (questions.length > 0) {
    return {
      canProceed: false,
      interrupt: {
        type: questions.some(q => q.type === 'auth') ? 'auth_required' : 'user_input_required',
        message: 'There were issues connecting to the API. Please provide the following information:',
        questions,
        issues,
      },
      apiTests,
      resolvedParameters,
      relevantEndpoints,
    };
  }

  // Check for failed API tests - these ARE blockers
  // If we can't fetch data, we shouldn't generate code that will fail
  const failedTests = apiTests.filter(t => !t.success);
  if (failedTests.length > 0) {
    log.warn({ failedCount: failedTests.length }, 'API test(s) failed - blocking generation');
    
    for (const test of failedTests) {
      log.debug({ dataSource: test.dataSourceName, error: test.errorMessage }, 'Failed test');
      
      // Add appropriate question based on the error
      if (test.requiresAuth) {
        // Already handled above
        continue;
      }
      
      // Check if it's a URL parsing error (empty/invalid base URL)
      if (test.errorMessage?.includes('parse URL') || test.errorMessage?.includes('Invalid URL')) {
        questions.push({
          id: `${test.dataSourceId}:base_url`,
          dataSourceId: test.dataSourceId,
          dataSourceName: test.dataSourceName,
          type: 'base_url',
          paramName: 'baseUrl',
          question: 'What is the full base URL for this API?',
          helpText: `The current URL appears to be invalid or incomplete. Please provide the complete API base URL (e.g., https://api.example.com/v1).`,
          inputType: 'text',
          required: true,
        });
        issues.push(`${test.dataSourceName}: Invalid or missing base URL`);
      } else if (test.errorMessage?.includes('ENOTFOUND') || test.errorMessage?.includes('getaddrinfo')) {
        // DNS resolution failed - domain doesn't exist
        questions.push({
          id: `${test.dataSourceId}:check_url`,
          dataSourceId: test.dataSourceId,
          dataSourceName: test.dataSourceName,
          type: 'confirmation',
          question: `The API server at "${test.endpoint}" could not be reached. Is the URL correct?`,
          helpText: 'Please verify the API URL is correct and the server is running.',
          inputType: 'text',
          required: true,
        });
        issues.push(`${test.dataSourceName}: API server not reachable - ${test.errorMessage}`);
      } else if (test.errorMessage?.includes('ECONNREFUSED')) {
        // Connection refused - server not running
        questions.push({
          id: `${test.dataSourceId}:server_down`,
          dataSourceId: test.dataSourceId,
          dataSourceName: test.dataSourceName,
          type: 'confirmation',
          question: `Cannot connect to "${test.endpoint}". Is the API server running?`,
          helpText: 'The server refused the connection. Please ensure the API is running and accessible.',
          inputType: 'text',
          required: true,
        });
        issues.push(`${test.dataSourceName}: Connection refused - server may be down`);
      } else if (test.statusCode && test.statusCode >= 400) {
        // HTTP error
        questions.push({
          id: `${test.dataSourceId}:http_error`,
          dataSourceId: test.dataSourceId,
          dataSourceName: test.dataSourceName,
          type: 'confirmation',
          question: `API returned error ${test.statusCode}. Do you need to provide authentication or check the endpoint?`,
          helpText: `Endpoint: ${test.endpoint}\nError: ${test.errorMessage || `HTTP ${test.statusCode}`}`,
          inputType: 'text',
          required: true,
        });
        issues.push(`${test.dataSourceName}: API returned HTTP ${test.statusCode}`);
      } else {
        // Generic error
        questions.push({
          id: `${test.dataSourceId}:api_error`,
          dataSourceId: test.dataSourceId,
          dataSourceName: test.dataSourceName,
          type: 'confirmation',
          question: `Failed to connect to the API. Can you verify the connection details?`,
          helpText: `Endpoint: ${test.endpoint}\nError: ${test.errorMessage || 'Unknown error'}`,
          inputType: 'text',
          required: true,
        });
        issues.push(`${test.dataSourceName}: ${test.errorMessage || 'Failed to connect'}`);
      }
    }

    // Return interrupt with all questions
    return {
      canProceed: false,
      interrupt: {
        type: 'api_error',
        message: 'Unable to connect to the API. Please verify the following:',
        questions,
        issues,
      },
      apiTests,
      resolvedParameters,
      relevantEndpoints,
    };
  }

  log.info('All checks passed, proceeding with code generation');
  if (relevantEndpoints && relevantEndpoints.length > 0) {
    log.info({
      endpoints: relevantEndpoints.map(re => ({
        method: re.endpoint.method,
        path: re.endpoint.path,
        reason: re.reason,
      })),
    }, 'Relevant endpoints for this task');
  }
  
  return {
    canProceed: true,
    apiTests,
    resolvedParameters,
    relevantEndpoints,
  };
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Generate a user-friendly question for a dynamic parameter
 */
function generateParameterQuestion(paramName: string, endpointPath: string): { question: string; helpText: string } {
  const nameLower = paramName.toLowerCase();
  
  // Common parameter patterns with specific questions
  if (nameLower.includes('org') && nameLower.includes('id')) {
    return {
      question: 'What is your Organization ID?',
      helpText: `This is needed to access the endpoint: ${endpointPath}. You can usually find this in your account settings or URL when logged in.`,
    };
  }
  
  if (nameLower.includes('workspace') && nameLower.includes('id')) {
    return {
      question: 'What is your Workspace ID?',
      helpText: `This is needed to access the endpoint: ${endpointPath}. Check your workspace settings or the URL when you're in a workspace.`,
    };
  }
  
  if (nameLower.includes('tenant') && nameLower.includes('id')) {
    return {
      question: 'What is your Tenant ID?',
      helpText: `This is needed to access the endpoint: ${endpointPath}. This is typically provided by your administrator.`,
    };
  }
  
  if (nameLower.includes('project') && nameLower.includes('id')) {
    return {
      question: 'What is your Project ID?',
      helpText: `This is needed to access the endpoint: ${endpointPath}. You can find this in your project settings.`,
    };
  }
  
  if (nameLower.includes('user') && nameLower.includes('id')) {
    return {
      question: 'What is the User ID?',
      helpText: `This is needed to access the endpoint: ${endpointPath}. For your own user ID, check your profile settings.`,
    };
  }
  
  if (nameLower.includes('team') && nameLower.includes('id')) {
    return {
      question: 'What is the Team ID?',
      helpText: `This is needed to access the endpoint: ${endpointPath}.`,
    };
  }
  
  if (nameLower === 'id') {
    // Generic ID - try to infer from endpoint path
    const pathParts = endpointPath.split('/').filter(p => p && !p.includes('{'));
    const resourceName = pathParts[pathParts.length - 1] || 'resource';
    return {
      question: `What is the ${resourceName} ID?`,
      helpText: `This is needed to access the endpoint: ${endpointPath}.`,
    };
  }
  
  // Generic fallback with formatting
  const formattedName = paramName
    .replace(/([A-Z])/g, ' $1')
    .replace(/[_-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  
  return {
    question: `What is the ${formattedName}?`,
    helpText: `This parameter is required for the endpoint: ${endpointPath}`,
  };
}

/**
 * Replace a dynamic parameter in a URL with a value
 */
function replaceParameter(url: string, paramName: string, value: string): string {
  // Replace all common patterns
  let result = url;
  result = result.replace(new RegExp(`\\{${paramName}\\}`, 'gi'), value);
  result = result.replace(new RegExp(`:${paramName}(?=\\/|$|\\?)`, 'gi'), value);
  result = result.replace(new RegExp(`<${paramName}>`, 'gi'), value);
  result = result.replace(new RegExp(`\\[${paramName}\\]`, 'gi'), value);
  return result;
}

/**
 * Build resolved base URLs from preflight results
 */
export function buildResolvedDataSources(
  dataSources: DataSource[],
  resolvedParameters: Record<string, Record<string, string>>
): DataSource[] {
  return dataSources.map(ds => {
    if (ds.type !== 'rest') return ds;
    
    const dsParams = resolvedParameters[ds.id] || {};
    let baseUrl = ds.schema?.parsed?.baseUrl || (ds.config as RestConfig).baseUrl || '';
    
    // Apply URL parameters
    for (const [paramName, paramValue] of Object.entries(dsParams)) {
      if (!paramName.startsWith('header:')) {
        baseUrl = replaceParameter(baseUrl, paramName, paramValue);
      }
    }
    
    // Build resolved headers
    const config = ds.config as RestConfig;
    const headers = { ...config.headers };
    for (const [paramName, paramValue] of Object.entries(dsParams)) {
      if (paramName.startsWith('header:')) {
        const headerName = paramName.replace('header:', '');
        headers[headerName] = paramValue;
      }
    }
    
    // Return updated data source with resolved values
    return {
      ...ds,
      config: {
        ...config,
        baseUrl,
        headers,
      },
      schema: ds.schema ? {
        ...ds.schema,
        parsed: {
          ...ds.schema.parsed,
          baseUrl,
          // Clear hasUnresolvedParams since we've resolved them
          hasUnresolvedParams: false,
        },
      } : undefined,
    };
  });
}

