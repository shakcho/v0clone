import type { 
  RestConfig, 
  DataSourceSchema, 
  ParsedSchema, 
  EndpointSchema, 
  TypeSchema, 
  ParameterSchema, 
  PropertySchema,
  DataSourceDynamicParam,
} from '../../types';
import { z } from 'zod';
import { detectDynamicParameters } from '../validation/api-validator';
import { logger } from '../../lib/logger';

const log = logger.child({ scope: 'rest-connector' });

// ============================================================================
// OpenAPI Spec Interfaces
// ============================================================================

interface OpenAPISpec {
  openapi?: string;
  swagger?: string;
  info?: {
    title?: string;
    version?: string;
    description?: string;
  };
  servers?: Array<{ url: string; description?: string }>;
  host?: string; // Swagger 2.0
  basePath?: string; // Swagger 2.0
  paths?: Record<string, Record<string, OpenAPIOperation>>;
  components?: {
    schemas?: Record<string, OpenAPISchema>;
  };
  definitions?: Record<string, OpenAPISchema>; // Swagger 2.0
}

interface OpenAPIOperation {
  summary?: string;
  description?: string;
  operationId?: string;
  tags?: string[];
  parameters?: OpenAPIParameter[];
  requestBody?: {
    content?: Record<string, { schema?: OpenAPISchema }>;
  };
  responses?: Record<string, { description?: string; content?: Record<string, { schema?: OpenAPISchema }> }>;
}

interface OpenAPIParameter {
  name: string;
  in: 'query' | 'path' | 'header' | 'cookie';
  required?: boolean;
  schema?: OpenAPISchema;
  type?: string; // Swagger 2.0
  description?: string;
}

interface OpenAPISchema {
  type?: string;
  format?: string;
  properties?: Record<string, OpenAPISchema>;
  items?: OpenAPISchema;
  enum?: string[];
  $ref?: string;
  nullable?: boolean;
  description?: string;
  required?: string[];
}

// ============================================================================
// Zod Schemas for Validation
// ============================================================================

const OpenAPISpecSchema = z.object({
  openapi: z.string().optional(),
  swagger: z.string().optional(),
  info: z.object({
    title: z.string().optional(),
    version: z.string().optional(),
    description: z.string().optional(),
  }).optional(),
  paths: z.record(z.string(), z.record(z.string(), z.any())).optional(),
}).passthrough();

// ============================================================================
// Main Introspection Function
// ============================================================================

/**
 * Smart introspection - handles multiple scenarios:
 * 1. Direct spec content (JSON)
 * 2. OpenAPI/Swagger spec URL
 * 3. Swagger UI / ReDoc docs page (extracts spec URL from HTML)
 * 4. Generic docs page (parses HTML for API info)
 * 5. Base API URL (tries common spec locations)
 */
export async function introspectRestApi(config: RestConfig): Promise<DataSourceSchema> {
  // Priority 1: Direct spec content provided
  if (config.specContent) {
    log.info('Parsing provided spec content');
    return parseSpecContent(config.specContent, config.baseUrl);
  }

  // Priority 2: URL provided - smart detection
  const url = config.specUrl || config.baseUrl || config.docsUrl;
  if (url) {
    return smartIntrospect(url.trim(), config.headers);
  }

  throw new Error('Please provide an API URL, docs URL, or paste a spec');
}

/**
 * Smart introspection from a URL - detects what type of page it is
 */
async function smartIntrospect(
  url: string, 
  headers?: Record<string, string>
): Promise<DataSourceSchema> {
  log.info({ url }, 'Introspecting');
  
  try {
    const response = await fetchWithTimeout(url, headers);
    
    if (!response.ok) {
      throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
    }

    const contentType = response.headers.get('content-type') || '';
    const text = await response.text();

    // Case 1: Direct JSON response - might be OpenAPI spec or API discovery endpoint
    if (contentType.includes('application/json') || text.trim().startsWith('{')) {
      try {
        const json = JSON.parse(text);
        if (isOpenAPISpec(json)) {
          log.info('URL is an OpenAPI/Swagger spec');
          return {
            raw: text,
            parsed: parseOpenAPISpec(json, extractBaseUrl(url)),
          };
        }
        
        // Check if it's an API discovery/root endpoint
        // These endpoints list available resources with URLs
        // e.g., { "users": "https://api.example.com/users", "posts": "..." }
        const discoveredSchema = parseApiDiscoveryEndpoint(json, url);
        if (discoveredSchema) {
          log.info('URL is an API discovery endpoint');
          return discoveredSchema;
        }
        
        log.info('URL returns JSON but not OpenAPI spec');
      } catch {
        // Not valid JSON
      }
    }

    // Case 2: HTML page - could be docs page with embedded spec
    if (contentType.includes('text/html') || text.trim().startsWith('<!') || text.trim().startsWith('<html')) {
      log.info('URL is an HTML page, analyzing');
      return parseDocsPage(url, text, headers);
    }

    // Case 3: Try to discover spec at common locations
    log.info('Trying to discover OpenAPI spec at common locations');
    const discovered = await discoverOpenAPISpec(url, headers);
    if (discovered) {
      return discovered;
    }

  } catch (error) {
    log.warn({ error: error instanceof Error ? error.message : 'Unknown error' }, 'Fetch failed');
    
    // Still try discovery from base URL
    const discovered = await discoverOpenAPISpec(url, headers);
    if (discovered) {
      return discovered;
    }
  }

  // Fallback: Create reference schema
  log.info('Could not extract API schema, creating reference');
  return createReferenceSchema(url);
}

/**
 * Parse an HTML docs page to extract API information
 * Handles: Swagger UI, ReDoc, Stoplight, custom docs pages
 */
async function parseDocsPage(
  url: string,
  html: string,
  headers?: Record<string, string>
): Promise<DataSourceSchema> {
  const baseUrl = extractBaseUrl(url);
  
  // Strategy 0: For JS-rendered pages (small HTML), try API discovery first
  // JS-rendered pages typically have small initial HTML (<50KB) with mostly scripts
  const isLikelyJSRendered = html.length < 50000 && 
    (html.includes('__NEXT_DATA__') || 
     html.includes('_app.js') || 
     html.includes('react') ||
     html.includes('webpack'));
  
  if (isLikelyJSRendered) {
    log.info('Page appears to be JavaScript-rendered, trying API discovery first');
    const discovered = await discoverOpenAPISpec(url, headers);
    if (discovered && discovered.parsed.endpoints && discovered.parsed.endpoints.length > 0) {
      log.info('Found API via discovery endpoint');
      return discovered;
    }
  }
  
  // Strategy 1: Look for OpenAPI spec URL in the HTML
  const specUrl = extractSpecUrlFromHtml(html, url);
  if (specUrl) {
    log.info({ specUrl }, 'Found potential spec source');
    try {
      const specResponse = await fetchWithTimeout(specUrl, headers);
      if (specResponse.ok) {
        const specText = await specResponse.text();
        
        // Try to parse as JSON directly
        try {
          const spec = JSON.parse(specText);
          if (isOpenAPISpec(spec)) {
            log.info('Successfully fetched OpenAPI spec from docs page');
            return {
              raw: specText,
              parsed: parseOpenAPISpec(spec, baseUrl),
            };
          }
        } catch {
          // Not valid JSON - might be JavaScript with embedded spec
        }
        
        // Check if it's a JS file with embedded spec (swagger-ui-init.js pattern)
        if (specUrl.includes('.js')) {
          const embeddedSpec = extractEmbeddedSpec(specText);
          if (embeddedSpec) {
            log.info('Extracted embedded OpenAPI spec from JavaScript');
            return {
              raw: JSON.stringify(embeddedSpec, null, 2),
              parsed: parseOpenAPISpec(embeddedSpec, baseUrl),
            };
          }
        }
      }
    } catch (error) {
      log.debug({ specUrl, error: String(error) }, 'Failed to fetch spec');
    }
  }

  // Strategy 2: Extract endpoints directly from HTML
  const extractedEndpoints = extractEndpointsFromHtml(html, baseUrl);
  if (extractedEndpoints.length > 0) {
    // Check if we detected a base URL from full URLs in the documentation
    const detectedBaseUrl = (extractedEndpoints as any).__detectedBaseUrl;
    const effectiveBaseUrl = detectedBaseUrl || baseUrl;
    
    log.info({ count: extractedEndpoints.length }, 'Extracted endpoints from HTML');
    if (detectedBaseUrl) {
      log.info({ baseUrl: detectedBaseUrl }, 'Using detected base URL');
    }
    
    return {
      raw: JSON.stringify({
        type: 'html-extracted',
        sourceUrl: url,
        baseUrl: effectiveBaseUrl,
        extractedAt: new Date().toISOString(),
      }, null, 2),
      parsed: {
        baseUrl: effectiveBaseUrl,
        endpoints: extractedEndpoints,
        types: [],
      },
    };
  }

  // Strategy 3: Try discovery at common paths relative to the page
  const discovered = await discoverOpenAPISpec(url, headers);
  if (discovered) {
    return discovered;
  }

  // Fallback: Create reference with the docs URL
  return createReferenceSchema(url, baseUrl);
}

/**
 * Extract embedded OpenAPI spec from JavaScript content
 * Handles swagger-ui-init.js pattern where spec is inline
 */
function extractEmbeddedSpec(jsContent: string): OpenAPISpec | null {
  // Pattern 1: swaggerDoc: { ... } or "swaggerDoc": { ... }
  const swaggerDocPatterns = [
    /"swaggerDoc"\s*:\s*(\{[\s\S]*?\})\s*,\s*"customOptions"/,
    /swaggerDoc\s*:\s*(\{[\s\S]*?\})\s*,\s*customOptions/,
    /"swaggerDoc"\s*:\s*(\{[\s\S]*?\})\s*\}/,
    /swaggerDoc\s*:\s*(\{[\s\S]*?\})\s*\}/,
  ];

  for (const pattern of swaggerDocPatterns) {
    const match = jsContent.match(pattern);
    if (match && match[1]) {
      try {
        // The matched content might be truncated, so we need to find the complete JSON
        const startIndex = jsContent.indexOf(match[1]);
        const completeJson = extractCompleteJson(jsContent, startIndex);
        if (completeJson) {
          const spec = JSON.parse(completeJson);
          if (isOpenAPISpec(spec)) {
            return spec;
          }
        }
      } catch {
        // Failed to parse, try next pattern
      }
    }
  }

  // Pattern 2: Look for openapi or swagger at the start of a JSON object
  const specStartPatterns = [
    /"openapi"\s*:\s*"[^"]+"/,
    /"swagger"\s*:\s*"[^"]+"/,
    /openapi\s*:\s*"[^"]+"/,
    /swagger\s*:\s*"[^"]+"/,
  ];

  for (const pattern of specStartPatterns) {
    const match = jsContent.match(pattern);
    if (match) {
      // Find the opening brace before this match
      const matchIndex = jsContent.indexOf(match[0]);
      let braceIndex = matchIndex;
      
      // Look backwards for the opening brace
      while (braceIndex > 0 && jsContent[braceIndex] !== '{') {
        braceIndex--;
      }
      
      if (jsContent[braceIndex] === '{') {
        const completeJson = extractCompleteJson(jsContent, braceIndex);
        if (completeJson) {
          try {
            const spec = JSON.parse(completeJson);
            if (isOpenAPISpec(spec)) {
              return spec;
            }
          } catch {
            // Continue searching
          }
        }
      }
    }
  }

  return null;
}

/**
 * Extract a complete JSON object starting at the given index
 */
function extractCompleteJson(content: string, startIndex: number): string | null {
  if (content[startIndex] !== '{') return null;
  
  let depth = 0;
  let inString = false;
  let escapeNext = false;
  
  for (let i = startIndex; i < content.length; i++) {
    const char = content[i];
    
    if (escapeNext) {
      escapeNext = false;
      continue;
    }
    
    if (char === '\\') {
      escapeNext = true;
      continue;
    }
    
    if (char === '"' && !escapeNext) {
      inString = !inString;
      continue;
    }
    
    if (!inString) {
      if (char === '{') {
        depth++;
      } else if (char === '}') {
        depth--;
        if (depth === 0) {
          return content.slice(startIndex, i + 1);
        }
      }
    }
  }
  
  return null;
}

/**
 * Extract OpenAPI spec URL from HTML content
 * Looks for common patterns in Swagger UI, ReDoc, etc.
 */
function extractSpecUrlFromHtml(html: string, pageUrl: string): string | null {
  const patterns = [
    // Swagger UI init.js (common pattern - spec embedded in JS file)
    /["']([^"']*swagger-ui-init\.js)["']/i,
    
    // Swagger UI patterns
    /url:\s*["']([^"']+\.json)["']/i,
    /url:\s*["']([^"']+openapi[^"']*)["']/i,
    /url:\s*["']([^"']+swagger[^"']*)["']/i,
    /spec:\s*["']([^"']+)["']/i,
    /specUrl:\s*["']([^"']+)["']/i,
    
    // ReDoc patterns
    /spec-url=["']([^"']+)["']/i,
    
    // Generic patterns
    /["']([^"']*\/openapi\.json)["']/i,
    /["']([^"']*\/swagger\.json)["']/i,
    /["']([^"']*\/api-docs)["']/i,
    /["']([^"']*\/v[0-9]+\/openapi\.json)["']/i,
    /["']([^"']*\/api\/openapi\.json)["']/i,
    
    // Data attributes
    /data-url=["']([^"']+)["']/i,
    /data-spec=["']([^"']+)["']/i,
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match && match[1]) {
      let specUrl = match[1];
      
      // Skip CSS and bundle files
      if (specUrl.includes('.css') || specUrl.includes('-bundle')) continue;
      
      // Handle relative URLs
      if (specUrl.startsWith('./')) {
        const urlObj = new URL(pageUrl);
        const basePath = urlObj.pathname.replace(/\/$/, '');
        specUrl = urlObj.origin + basePath + '/' + specUrl.slice(2);
      } else if (specUrl.startsWith('/')) {
        const urlObj = new URL(pageUrl);
        specUrl = urlObj.origin + specUrl;
      } else if (!specUrl.startsWith('http')) {
        const urlObj = new URL(pageUrl);
        const basePath = urlObj.pathname.replace(/\/[^\/]*$/, '');
        specUrl = urlObj.origin + basePath + '/' + specUrl;
      }
      
      return specUrl;
    }
  }

  return null;
}

/**
 * Extract API endpoints directly from HTML documentation
 * Uses regex patterns to find common documentation structures
 */
function extractEndpointsFromHtml(html: string, baseUrl: string): EndpointSchema[] {
  const endpoints: EndpointSchema[] = [];
  const seenPaths = new Set<string>();
  let detectedBaseUrl: string | null = null;

  /**
   * Helper to check if a path looks like a GitHub URL or social link
   */
  function isNonApiPath(path: string): boolean {
    // GitHub-style paths: /username/repo-name (exactly 2 segments, both look like identifiers)
    const githubPattern = /^\/[a-zA-Z][\w-]+\/[a-zA-Z][\w-]+$/;
    if (githubPattern.test(path)) {
      // Check if it looks more like a GitHub repo than an API path
      // API paths usually have lowercase segments, often with common prefixes
      const segments = path.split('/').filter(Boolean);
      if (segments.length === 2) {
        // If segments look like username/repo (contain hyphens, mixed case), skip
        const hasGithubRepoPattern = segments.some(s => 
          /[A-Z]/.test(s) || // Has uppercase letters
          /-/.test(s) || // Has hyphens (common in repo names)
          s.endsWith('wrapper') || // Common library naming
          s.endsWith('client') ||
          s.endsWith('sdk')
        );
        if (hasGithubRepoPattern) {
          return true;
        }
      }
    }
    
    // Skip social media and known non-API paths
    const nonApiPatterns = [
      /^\/(?:twitter|github|linkedin|facebook|instagram)\.com/i,
      /^\/(?:t\.co|bit\.ly|goo\.gl)/i,
      /^\/(?:docs|about|blog|support|help|contact|privacy|terms)/i,
      /^\/(?:login|signup|register|auth)/i,
      /^\/[^/]+\.(png|jpg|gif|svg|ico|pdf|zip)$/i,
    ];
    
    for (const pattern of nonApiPatterns) {
      if (pattern.test(path)) {
        return true;
      }
    }
    
    return false;
  }

  /**
   * Helper to extract path from full URL or return path as-is
   */
  function extractPathFromUrl(urlOrPath: string): { path: string; extractedBaseUrl?: string } | null {
    // Clean up the input
    urlOrPath = urlOrPath.trim();
    urlOrPath = urlOrPath.replace(/[<>]/g, ''); // Remove HTML artifacts
    urlOrPath = urlOrPath.replace(/\s+.*$/, ''); // Remove anything after whitespace
    
    // Skip static assets
    if (urlOrPath.includes('.html') || urlOrPath.includes('.css') || urlOrPath.includes('.js')) {
      return null;
    }
    if (urlOrPath.length < 2 || urlOrPath.length > 300) {
      return null;
    }

    // Handle full URLs (e.g., https://rickandmortyapi.com/api/character)
    if (urlOrPath.startsWith('http://') || urlOrPath.startsWith('https://')) {
      try {
        const url = new URL(urlOrPath);
        // Skip external links (GitHub, social media, etc.)
        const host = url.hostname.toLowerCase();
        if (host.includes('github.com') || 
            host.includes('twitter.com') || 
            host.includes('linkedin.com') ||
            host.includes('facebook.com') ||
            host.includes('npmjs.com') ||
            host.includes('pypi.org')) {
          return null;
        }
        
        // Extract the path (including query string if present)
        let path = url.pathname;
        if (url.search) {
          path += url.search;
        }
        // Get base URL for later use
        const extractedBaseUrl = url.origin;
        return { path: path || '/', extractedBaseUrl };
      } catch {
        // Invalid URL, try to extract path manually
        const match = urlOrPath.match(/https?:\/\/[^\/]+(.+)/);
        if (match && match[1]) {
          return { path: match[1] };
        }
        return null;
      }
    }

    // Handle relative paths
    if (urlOrPath.startsWith('/')) {
      // Filter out non-API paths
      if (isNonApiPath(urlOrPath)) {
        return null;
      }
      return { path: urlOrPath };
    }

    return null;
  }

  /**
   * Helper to add an endpoint if not already seen
   */
  function addEndpoint(method: string, pathOrUrl: string, summary?: string): boolean {
    const result = extractPathFromUrl(pathOrUrl);
    if (!result) return false;

    let { path } = result;
    const { extractedBaseUrl } = result;

    // Store the first detected base URL
    if (extractedBaseUrl && !detectedBaseUrl) {
      detectedBaseUrl = extractedBaseUrl;
      log.info({ baseUrl: detectedBaseUrl }, 'Detected API base URL from docs');
    }

    // Normalize path params: :id, {id}, <id> -> {id}
    path = path.replace(/:(\w+)/g, '{$1}');
    path = path.replace(/<(\w+)>/g, '{$1}');

    // Remove trailing query params for the key (but keep path params)
    const pathWithoutQuery = path.split('?')[0];
    const key = `${method}:${pathWithoutQuery}`;

    if (!seenPaths.has(key)) {
      seenPaths.add(key);
      endpoints.push({
        path: pathWithoutQuery,
        method,
        summary,
        description: undefined,
        parameters: extractPathParams(pathWithoutQuery),
        responses: {},
      });
      return true;
    }
    return false;
  }

  let match;

  // Pattern 1: HTTP method followed by full URL (common in modern docs)
  // Matches: GET https://api.example.com/users, POST https://api.example.com/users/:id
  const methodFullUrlPattern = /\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(https?:\/\/[^\s<>"'`]+)/gi;
  
  while ((match = methodFullUrlPattern.exec(html)) !== null) {
    const method = match[1].toUpperCase();
    const url = match[2];
    addEndpoint(method, url);
  }

  // Pattern 2: HTTP method followed by path (common in docs)
  // Matches: GET /api/users, POST /users/:id, etc.
  const methodPathPattern = /\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/[\/\w\-\:\{\}\.\?\=\&\[\]]+)/gi;
  
  while ((match = methodPathPattern.exec(html)) !== null) {
    const method = match[1].toUpperCase();
    const path = match[2];
    addEndpoint(method, path);
  }

  // Pattern 3: Look for API endpoint blocks in common doc formats
  // e.g., <code>GET /api/users</code> or <code>GET https://api.example.com/users</code>
  const codeBlockPattern = /<code[^>]*>\s*(GET|POST|PUT|PATCH|DELETE)\s+([^<]+)<\/code>/gi;
  
  while ((match = codeBlockPattern.exec(html)) !== null) {
    const method = match[1].toUpperCase();
    const pathOrUrl = match[2].trim();
    addEndpoint(method, pathOrUrl);
  }

  // Pattern 4: Look for pre/code blocks with shell-style commands
  // e.g., <pre>GET https://api.example.com/users</pre>
  const preBlockPattern = /<pre[^>]*>[\s\S]*?(GET|POST|PUT|PATCH|DELETE)\s+(https?:\/\/[^\s<>"'`]+|\/[^\s<>"'`]+)[\s\S]*?<\/pre>/gi;
  
  while ((match = preBlockPattern.exec(html)) !== null) {
    const method = match[1].toUpperCase();
    const pathOrUrl = match[2].trim();
    addEndpoint(method, pathOrUrl);
  }

  // Pattern 5: Look for endpoint definitions in JSON-LD or structured data
  const jsonLdPattern = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  while ((match = jsonLdPattern.exec(html)) !== null) {
    try {
      const jsonLd = JSON.parse(match[1]);
      // Extract endpoints from structured data if present
      if (jsonLd.potentialAction) {
        // Handle schema.org actions
      }
    } catch {
      // Invalid JSON-LD
    }
  }

  // Pattern 6: Look for /endpoint paths in documentation (backtick-wrapped)
  // Matches: `/character`, `/location`, `/episode` etc.
  const backtickPathPattern = /`(\/[a-zA-Z][a-zA-Z0-9\/_\-\{\}:]+)`/g;
  const methodContextPattern = /\b(GET|POST|PUT|PATCH|DELETE)\b/i;
  
  while ((match = backtickPathPattern.exec(html)) !== null) {
    const path = match[1];
    // Look for a method in nearby context (within 200 chars before)
    const contextStart = Math.max(0, match.index - 200);
    const context = html.slice(contextStart, match.index);
    const methodMatch = context.match(methodContextPattern);
    
    if (methodMatch) {
      addEndpoint(methodMatch[1].toUpperCase(), path);
    }
  }

  // Pattern 7: Look for common REST API path patterns in text
  // Only match paths that clearly look like API endpoints (must have /api/ or /v1/ etc.)
  // This is conservative to avoid matching non-API paths
  const restPathPattern = /\b(\/(?:api|v[1-9])\/[a-zA-Z][a-zA-Z0-9\/_\-\{\}:\[\]]+)(?:\s|$|<|")/gi;
  
  while ((match = restPathPattern.exec(html)) !== null) {
    let path = match[1];
    // Clean up trailing characters
    path = path.replace(/[<>"'\s]+$/, '');
    // Only add if path is reasonable length and doesn't have file extensions
    if (path.length > 5 && path.length < 100 && !path.includes('.')) {
      // Default to GET for discovered paths without explicit method
      addEndpoint('GET', path);
    }
  }

  // If we found endpoints with full URLs, update base URL in the return value
  // We'll handle this by adding a property to track discovered baseUrl
  if (detectedBaseUrl && endpoints.length > 0) {
    // Store detected base URL in the first endpoint for later retrieval
    // This is a bit hacky but allows us to pass this info up
    (endpoints as any).__detectedBaseUrl = detectedBaseUrl;
  }

  log.info({ count: endpoints.length }, 'Extracted endpoints from HTML documentation');
  
  return endpoints;
}

/**
 * Extract path parameters from a path string
 */
function extractPathParams(path: string): ParameterSchema[] {
  const params: ParameterSchema[] = [];
  const paramPattern = /\{(\w+)\}/g;
  let match;
  
  while ((match = paramPattern.exec(path)) !== null) {
    params.push({
      name: match[1],
      in: 'path',
      required: true,
      type: 'string',
    });
  }
  
  return params;
}

/**
 * Discover OpenAPI spec at common locations
 */
async function discoverOpenAPISpec(
  url: string, 
  headers?: Record<string, string>
): Promise<DataSourceSchema | null> {
  // Get multiple base URL candidates
  const baseUrls = getBaseUrlCandidates(url);
  
  // Common spec paths to try
  const specPaths = [
    '/openapi.json',
    '/swagger.json',
    '/api-docs',
    '/api-docs.json',
    '/api/openapi.json',
    '/api/swagger.json',
    '/v1/openapi.json',
    '/v2/openapi.json',
    '/v3/openapi.json',
    '/api/v1/openapi.json',
    '/api/v2/openapi.json',
    '/docs/openapi.json',
    '/swagger/v1/swagger.json',
    '/.well-known/openapi.json',
    '/spec.json',
    '/schema.json',
  ];
  
  // Also try common API root/discovery endpoints
  const apiDiscoveryPaths = [
    '/api',
    '/api/v1',
    '/api/v2',
    '/v1',
    '/v2',
    '', // Try root endpoint as well
  ];

  for (const baseUrl of baseUrls) {
    // First try OpenAPI spec paths
    for (const path of specPaths) {
      try {
        const specUrl = baseUrl + path;
        log.debug({ specUrl }, 'Trying spec');
        
        const response = await fetchWithTimeout(specUrl, headers, 3000);
        
        if (response.ok) {
          const text = await response.text();
          try {
            const spec = JSON.parse(text);
            if (isOpenAPISpec(spec)) {
              log.info({ specUrl }, 'Found OpenAPI spec');
              return {
                raw: text,
                parsed: parseOpenAPISpec(spec, baseUrl),
              };
            }
          } catch {
            // Not valid JSON
          }
        }
      } catch {
        // Failed to fetch, continue
      }
    }
    
    // Then try API discovery/root endpoints
    for (const path of apiDiscoveryPaths) {
      try {
        const discoveryUrl = baseUrl + path;
        log.debug({ discoveryUrl }, 'Trying API discovery');
        
        const response = await fetchWithTimeout(discoveryUrl, headers, 3000);
        
        if (response.ok) {
          const contentType = response.headers.get('content-type') || '';
          if (contentType.includes('application/json')) {
            const text = await response.text();
            try {
              const json = JSON.parse(text);
              
              // Check if it's an API discovery endpoint
              const discoveredSchema = parseApiDiscoveryEndpoint(json, discoveryUrl);
              if (discoveredSchema) {
                log.info({ discoveryUrl }, 'Found API discovery endpoint');
                return discoveredSchema;
              }
            } catch {
              // Not valid JSON
            }
          }
        }
      } catch {
        // Failed to fetch, continue
      }
    }
  }

  return null;
}

/**
 * Get multiple base URL candidates from a URL
 */
function getBaseUrlCandidates(url: string): string[] {
  try {
    const parsed = new URL(url);
    const candidates: string[] = [];
    
    // Origin (e.g., https://boozeapi.com)
    candidates.push(parsed.origin);
    
    // Origin + first path segment (e.g., https://boozeapi.com/api)
    const pathParts = parsed.pathname.split('/').filter(Boolean);
    if (pathParts.length > 0) {
      candidates.push(parsed.origin + '/' + pathParts[0]);
    }
    
    // Full path without trailing segment if it looks like a page
    if (pathParts.length > 1) {
      const withoutLast = pathParts.slice(0, -1);
      candidates.push(parsed.origin + '/' + withoutLast.join('/'));
    }
    
    // Full path without trailing slash
    candidates.push(parsed.origin + parsed.pathname.replace(/\/$/, ''));
    
    // Remove duplicates
    return [...new Set(candidates)];
  } catch {
    return [url];
  }
}

/**
 * Extract base URL from a URL
 */
function extractBaseUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.origin;
  } catch {
    return url;
  }
}

/**
 * Check if an object is a valid OpenAPI/Swagger spec
 */
function isOpenAPISpec(obj: unknown): obj is OpenAPISpec {
  if (typeof obj !== 'object' || obj === null) return false;
  const spec = obj as Record<string, unknown>;
  return !!(spec.openapi || spec.swagger);
}

/**
 * Parse an API discovery/root endpoint response
 * Many REST APIs have a root endpoint that lists available resources with URLs
 * e.g., { "characters": "https://api.example.com/characters", "locations": "..." }
 */
function parseApiDiscoveryEndpoint(
  json: Record<string, unknown>,
  sourceUrl: string
): DataSourceSchema | null {
  // Check if this looks like a discovery endpoint
  // Must be a simple object with string values that look like URLs
  const entries = Object.entries(json);
  
  if (entries.length === 0 || entries.length > 50) {
    return null; // Too few or too many entries
  }

  const resourceUrls: Array<{ name: string; url: string; path: string }> = [];
  let commonBaseUrl: string | null = null;

  for (const [key, value] of entries) {
    // Each value should be a URL string
    if (typeof value !== 'string') continue;
    if (!value.startsWith('http://') && !value.startsWith('https://')) continue;

    try {
      const parsedUrl = new URL(value);
      const path = parsedUrl.pathname;
      
      // Track the common base URL
      if (!commonBaseUrl) {
        commonBaseUrl = parsedUrl.origin;
      } else if (parsedUrl.origin !== commonBaseUrl) {
        // Different origins - not a typical discovery endpoint
        return null;
      }

      resourceUrls.push({
        name: key,
        url: value,
        path: path,
      });
    } catch {
      // Invalid URL
      continue;
    }
  }

  // Need at least 2 resource URLs to be considered a discovery endpoint
  if (resourceUrls.length < 2) {
    return null;
  }

  log.info({ count: resourceUrls.length }, 'Detected API discovery endpoint with resources');

  // Build endpoints from the discovered resources
  const endpoints: EndpointSchema[] = [];

  for (const resource of resourceUrls) {
    // Main collection endpoint: GET /resource
    endpoints.push({
      path: resource.path,
      method: 'GET',
      summary: `Get all ${resource.name}`,
      description: `Retrieve a list of ${resource.name}`,
      parameters: [],
      responses: {},
    });

    // Single item endpoint: GET /resource/{id}
    endpoints.push({
      path: `${resource.path}/{id}`,
      method: 'GET',
      summary: `Get a single ${resource.name.replace(/s$/, '')}`,
      description: `Retrieve a specific ${resource.name.replace(/s$/, '')} by ID`,
      parameters: [{
        name: 'id',
        in: 'path',
        required: true,
        type: 'string',
        description: `The ${resource.name.replace(/s$/, '')} ID`,
      }],
      responses: {},
    });
  }

  // Also add the root/discovery endpoint itself
  try {
    const sourceUrlParsed = new URL(sourceUrl);
    endpoints.unshift({
      path: sourceUrlParsed.pathname || '/api',
      method: 'GET',
      summary: 'API root/discovery endpoint',
      description: 'Returns links to all available resources',
      parameters: [],
      responses: {},
    });
  } catch {
    // Ignore if source URL is invalid
  }

  const schemaInfo = {
    type: 'api-discovery',
    sourceUrl: sourceUrl,
    baseUrl: commonBaseUrl,
    discoveredResources: resourceUrls.map(r => r.name),
    discoveredAt: new Date().toISOString(),
  };

  return {
    raw: JSON.stringify(schemaInfo, null, 2),
    parsed: {
      baseUrl: commonBaseUrl || undefined,
      apiTitle: `API discovered from ${sourceUrl}`,
      endpoints,
      types: [],
    },
  };
}

/**
 * Parse spec content directly
 */
function parseSpecContent(content: string, baseUrl?: string): DataSourceSchema {
  let spec: OpenAPISpec;
  
  try {
    spec = JSON.parse(content);
  } catch {
    if (content.includes('openapi:') || content.includes('swagger:')) {
      throw new Error('YAML format detected. Please convert to JSON or provide a URL.');
    }
    throw new Error('Invalid spec format. Please provide valid JSON.');
  }

  const result = OpenAPISpecSchema.safeParse(spec);
  if (!result.success) {
    log.warn({ issues: result.error.issues }, 'Spec validation warnings');
  }

  if (!isOpenAPISpec(spec)) {
    throw new Error('Invalid OpenAPI/Swagger spec. Missing "openapi" or "swagger" field.');
  }

  return {
    raw: content,
    parsed: parseOpenAPISpec(spec, baseUrl),
  };
}

/**
 * Create a reference schema when we can't find a spec
 */
function createReferenceSchema(url: string, baseUrl?: string): DataSourceSchema {
  const schemaInfo = {
    type: 'rest-api-reference',
    url: url,
    baseUrl: baseUrl || extractBaseUrl(url),
    note: 'Could not automatically extract API schema. You can paste an OpenAPI spec or manually add endpoints.',
    discoveredAt: new Date().toISOString(),
  };

  return {
    raw: JSON.stringify(schemaInfo, null, 2),
    parsed: {
      endpoints: [],
      types: [],
    },
  };
}

/**
 * Fetch with timeout helper
 */
async function fetchWithTimeout(
  url: string, 
  headers?: Record<string, string>,
  timeout = 10000
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);
  
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'v0-clone/1.0 (API Introspector)',
        'Accept': 'application/json, text/html, */*',
        ...headers,
      },
      signal: controller.signal,
    });
    return response;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Parse OpenAPI spec into our schema format
 */
function parseOpenAPISpec(spec: OpenAPISpec, baseUrl?: string): ParsedSchema {
  const endpoints: EndpointSchema[] = [];
  const types: TypeSchema[] = [];
  const dynamicParams: DataSourceDynamicParam[] = [];
  const seenParams = new Set<string>();

  // Extract base URL from spec - this is CRITICAL for code generation
  let apiBaseUrl = baseUrl;
  
  // Try to get from OpenAPI 3.x servers array
  if (spec.servers && spec.servers[0]?.url) {
    const serverUrl = spec.servers[0].url;
    // If server URL is relative (e.g., "/api"), combine with baseUrl
    if (serverUrl.startsWith('/') && baseUrl) {
      try {
        const parsed = new URL(baseUrl);
        apiBaseUrl = `${parsed.protocol}//${parsed.host}${serverUrl}`;
      } catch {
        apiBaseUrl = serverUrl;
      }
    } else if (serverUrl.startsWith('http')) {
      apiBaseUrl = serverUrl;
    }
  }
  
  // Fallback to Swagger 2.0 host + basePath
  if (!apiBaseUrl && spec.host) {
    const scheme = 'https';
    apiBaseUrl = `${scheme}://${spec.host}${spec.basePath || ''}`;
  }
  
  // If still no base URL, try to derive from the provided baseUrl
  if (!apiBaseUrl && baseUrl) {
    apiBaseUrl = baseUrl;
  }

  log.info({ baseUrl: apiBaseUrl || 'not found' }, 'API Base URL');
  
  // CRITICAL: Detect dynamic parameters in base URL
  if (apiBaseUrl) {
    const baseUrlParams = detectDynamicParameters(apiBaseUrl, 'baseUrl');
    for (const param of baseUrlParams) {
      if (!seenParams.has(param.name.toLowerCase())) {
        seenParams.add(param.name.toLowerCase());
        dynamicParams.push(param);
        log.warn({ param: param.name, question: param.userQuestion }, 'Dynamic parameter in base URL');
      }
    }
  }
  
  // Extract API metadata
  const apiTitle = spec.info?.title;
  const apiVersion = spec.info?.version;

  // Parse paths/endpoints
  if (spec.paths) {
    for (const [path, methods] of Object.entries(spec.paths)) {
      // Detect dynamic parameters in endpoint paths
      const pathParams = detectDynamicParameters(path, 'endpoint');
      for (const param of pathParams) {
        param.endpointPath = path;
        if (!seenParams.has(param.name.toLowerCase())) {
          seenParams.add(param.name.toLowerCase());
          dynamicParams.push(param);
        }
      }

      for (const [method, operation] of Object.entries(methods)) {
        if (typeof operation !== 'object' || operation === null) continue;
        if (['parameters', 'servers', 'summary', 'description'].includes(method)) continue;

        const op = operation as OpenAPIOperation;
        
        const endpoint: EndpointSchema = {
          path: path,
          method: method.toUpperCase(),
          summary: op.summary,
          description: op.description,
          parameters: parseParameters(op.parameters || []),
          responses: {},
        };

        // Parse request body (OpenAPI 3.x)
        if (op.requestBody?.content) {
          const jsonContent = op.requestBody.content['application/json'];
          if (jsonContent?.schema) {
            endpoint.requestBody = parseSchemaToType(jsonContent.schema, 'RequestBody', spec);
          }
        }

        // Parse responses
        if (op.responses) {
          for (const [statusCode, response] of Object.entries(op.responses)) {
            if (response?.content?.['application/json']?.schema) {
              endpoint.responses![statusCode] = parseSchemaToType(
                response.content['application/json'].schema,
                `Response${statusCode}`,
                spec
              );
            }
          }
        }

        endpoints.push(endpoint);
      }
    }
  }

  // Parse component schemas (OpenAPI 3.x) or definitions (Swagger 2.x)
  const schemas = spec.components?.schemas || spec.definitions || {};
  for (const [name, schema] of Object.entries(schemas)) {
    types.push(parseSchemaToType(schema, name, spec));
  }

  // Check if there are unresolved dynamic parameters in the base URL
  const hasUnresolvedParams = dynamicParams.some(
    p => p.location === 'baseUrl' && !p.currentValue
  );

  if (dynamicParams.length > 0) {
    log.info({
      count: dynamicParams.length,
      params: dynamicParams.map(p => ({ name: p.name, location: p.location })),
    }, 'Found dynamic parameters');
  }

  log.info({ endpoints: endpoints.length, types: types.length }, 'Parsed spec');

  return { 
    baseUrl: apiBaseUrl,
    apiTitle,
    apiVersion,
    endpoints, 
    types,
    dynamicParameters: dynamicParams.length > 0 ? dynamicParams : undefined,
    hasUnresolvedParams,
  };
}

function parseParameters(params: OpenAPIParameter[]): ParameterSchema[] {
  return params.map((param) => ({
    name: param.name,
    in: param.in,
    required: param.required || false,
    type: param.schema?.type || param.type || 'string',
    description: param.description,
  }));
}

function parseSchemaToType(schema: OpenAPISchema, name: string, spec: OpenAPISpec): TypeSchema {
  // Handle $ref
  if (schema.$ref) {
    const refName = schema.$ref.split('/').pop() || 'Unknown';
    const refSchema = spec.components?.schemas?.[refName] || spec.definitions?.[refName];
    if (refSchema) {
      return parseSchemaToType(refSchema, refName, spec);
    }
    return { name: refName, type: 'object' };
  }

  // Handle enum
  if (schema.enum) {
    return {
      name,
      type: 'enum',
      enumValues: schema.enum,
    };
  }

  // Handle array
  if (schema.type === 'array' && schema.items) {
    return {
      name,
      type: 'array',
      items: parseSchemaToType(schema.items, `${name}Item`, spec),
    };
  }

  // Handle object
  if (schema.type === 'object' || schema.properties) {
    const properties: Record<string, PropertySchema> = {};
    const required = schema.required || [];

    if (schema.properties) {
      for (const [propName, propSchema] of Object.entries(schema.properties)) {
        properties[propName] = {
          type: propSchema.type || 'any',
          nullable: propSchema.nullable || !required.includes(propName),
          description: propSchema.description,
          format: propSchema.format,
        };
      }
    }

    return {
      name,
      type: 'object',
      properties,
    };
  }

  // Handle primitives
  const typeMap: Record<string, TypeSchema['type']> = {
    string: 'string',
    number: 'number',
    integer: 'number',
    boolean: 'boolean',
  };

  return {
    name,
    type: typeMap[schema.type || ''] || 'string',
  };
}

export function generateRestSchemaDescription(schema: DataSourceSchema): string {
  const { parsed, raw } = schema;
  let description = '';

  // ============================================================
  // CRITICAL: Base URL - This MUST be used for all API calls
  // ============================================================
  let baseUrl = parsed.baseUrl;
  
  // Also try to extract from raw if not in parsed
  if (!baseUrl) {
    try {
      const rawParsed = JSON.parse(raw);
      if (rawParsed.servers?.[0]?.url) {
        baseUrl = rawParsed.servers[0].url;
      } else if (rawParsed.host) {
        baseUrl = `https://${rawParsed.host}${rawParsed.basePath || ''}`;
      } else if (rawParsed.baseUrl) {
        baseUrl = rawParsed.baseUrl;
      }
    } catch {
      // Not valid JSON, skip
    }
  }

  // CRITICAL: Check for unresolved dynamic parameters
  if (parsed.hasUnresolvedParams && parsed.dynamicParameters) {
    const baseUrlParams = parsed.dynamicParameters.filter(p => p.location === 'baseUrl');
    if (baseUrlParams.length > 0) {
      description += `┌─────────────────────────────────────────────────────────────┐\n`;
      description += `│ ⚠️  DYNAMIC PARAMETERS DETECTED - USER INPUT REQUIRED       │\n`;
      description += `├─────────────────────────────────────────────────────────────┤\n`;
      for (const param of baseUrlParams) {
        description += `│ Parameter: ${param.name.padEnd(47)} │\n`;
        description += `│ Question: ${param.userQuestion.substring(0, 48).padEnd(48)} │\n`;
      }
      description += `└─────────────────────────────────────────────────────────────┘\n\n`;
      description += `**STOP**: Before generating code, ask the user for the values above.\n`;
      description += `Do NOT use 'undefined' or placeholder values for these parameters.\n\n`;
    }
  }

  // API Title and Version
  if (parsed.apiTitle) {
    description += `### ${parsed.apiTitle}`;
    if (parsed.apiVersion) {
      description += ` (v${parsed.apiVersion})`;
    }
    description += '\n\n';
  }

  // Base URL - VERY PROMINENT
  if (baseUrl) {
    description += `┌─────────────────────────────────────────────────────────────┐\n`;
    description += `│ BASE URL: ${baseUrl.padEnd(49)} │\n`;
    description += `│ ALL fetch() calls MUST use this as the base URL            │\n`;
    description += `│ Example: fetch(\`${baseUrl}/endpoint\`)              │\n`;
    description += `└─────────────────────────────────────────────────────────────┘\n\n`;
  }

  // Endpoints
  if (parsed.endpoints && parsed.endpoints.length > 0) {
    description += `### Available Endpoints (${parsed.endpoints.length})\n\n`;
    description += `| Method | Path | Description |\n`;
    description += `|--------|------|-------------|\n`;
    
    for (const endpoint of parsed.endpoints) {
      const summary = (endpoint.summary || endpoint.description || '').slice(0, 50);
      description += `| ${endpoint.method} | \`${endpoint.path}\` | ${summary} |\n`;
    }
    description += '\n';

    // Detailed endpoint info
    description += `### Endpoint Details\n\n`;
    for (const endpoint of parsed.endpoints) {
      const fullUrl = baseUrl ? `${baseUrl}${endpoint.path}` : endpoint.path;
      description += `#### ${endpoint.method} ${endpoint.path}\n`;
      description += `Full URL: \`${fullUrl}\`\n`;
      if (endpoint.summary) description += `Summary: ${endpoint.summary}\n`;
      
      if (endpoint.parameters && endpoint.parameters.length > 0) {
        description += '\nParameters:\n';
        for (const param of endpoint.parameters) {
          const reqText = param.required ? '**required**' : 'optional';
          description += `- \`${param.name}\` (${param.in}, ${param.type}, ${reqText})`;
          if (param.description) description += ` - ${param.description}`;
          description += '\n';
        }
      } else {
        description += '\nParameters: none\n';
      }
      
      // Show response type if available
      if (endpoint.responses) {
        const successResponse = endpoint.responses['200'] || endpoint.responses['201'];
        if (successResponse) {
          description += `\nResponse type: ${successResponse.name}\n`;
        }
      }
      description += '\n';
    }
  } else {
    description += '*No endpoints discovered. Try providing an OpenAPI spec.*\n\n';
  }

  // Types - show schemas for response/request bodies
  if (parsed.types && parsed.types.length > 0) {
    description += `### Data Types (${parsed.types.length})\n\n`;
    for (const type of parsed.types) {
      description += `#### ${type.name}\n`;
      if (type.properties) {
        description += '```typescript\n';
        description += `interface ${type.name} {\n`;
        for (const [propName, prop] of Object.entries(type.properties)) {
          const optional = prop.nullable ? '?' : '';
          description += `  ${propName}${optional}: ${prop.type};`;
          if (prop.description) description += ` // ${prop.description}`;
          description += '\n';
        }
        description += '}\n```\n\n';
      } else if (type.type === 'enum' && type.enumValues) {
        description += `Enum values: ${type.enumValues.join(' | ')}\n\n`;
      }
    }
  }

  return description;
}
