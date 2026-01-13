import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// ============================================================================
// Selection Key Utilities for Data Sources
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
 * Create a selection key for a Kognitos automation
 */
export function createAutomationSelectionKey(dataSourceId: string, automationId: string): string {
  return `${dataSourceId}:${automationId}`;
}

/**
 * Check if a selection key is for a specific data source (including its automations)
 */
export function isSelectionForDataSource(key: string, dataSourceId: string): boolean {
  const parsed = parseSelectionKey(key);
  return parsed.dataSourceId === dataSourceId;
}

/**
 * Get all automation IDs selected for a specific Kognitos data source
 */
export function getSelectedAutomationIds(selectedKeys: string[], dataSourceId: string): string[] {
  return selectedKeys
    .map(parseSelectionKey)
    .filter(parsed => parsed.dataSourceId === dataSourceId && parsed.isAutomation)
    .map(parsed => parsed.automationId!)
    .filter(Boolean);
}

/**
 * Get unique data source IDs from selection keys (extracts base dataSourceId from automation keys)
 */
export function getUniqueDataSourceIds(selectedKeys: string[]): string[] {
  const ids = new Set<string>();
  for (const key of selectedKeys) {
    const parsed = parseSelectionKey(key);
    ids.add(parsed.dataSourceId);
  }
  return Array.from(ids);
}

// ============================================================================
// Error Message Utilities
// ============================================================================

/**
 * Clean ANSI escape codes from a string
 */
export function stripAnsiCodes(str: string): string {
  // eslint-disable-next-line no-control-regex
  return str.replace(/\u001b\[[0-9;]*[a-zA-Z]/g, '');
}

/**
 * Format an error message for clean display in the UI
 * Always strips ANSI codes and formats nicely
 */
export function formatErrorForDisplay(fullError: string): {
  title: string;
  summary: string;
  file?: string;
  line?: number;
  isFixable: boolean;
} {
  const cleanError = stripAnsiCodes(fullError);
  
  // Common error patterns
  const patterns = {
    moduleNotFound: /Module not found: Can't resolve '([^']+)'/,
    exportError: /'([^']+)' is not exported from '([^']+)'/,
    syntaxError: /SyntaxError: ([^\n]+)/,
    parsingError: /Parsing ecmascript source code failed/i,
    unterminated: /Unterminated string constant/i,
    typeError: /TypeError: ([^\n]+)/,
    referenceError: /ReferenceError: ([^\n]+)/,
    networkError: /Failed to fetch|Network error|ECONNREFUSED|ETIMEDOUT|fetch failed/i,
    promiseRejection: /Unhandled Promise Rejection/i,
    buildError: /Error: ([^\n]+)/,
    fileLocation: /\.\/([^:]+):(\d+)/,
  };

  let title = 'Build Error';
  let summary = '';
  let file: string | undefined;
  let line: number | undefined;
  let isFixable = true;

  // Try to extract file and line
  const fileMatch = cleanError.match(patterns.fileLocation);
  if (fileMatch) {
    file = fileMatch[1];
    line = parseInt(fileMatch[2], 10);
  }

  // Detect error type and extract message
  if (patterns.moduleNotFound.test(cleanError)) {
    const match = cleanError.match(patterns.moduleNotFound);
    title = 'Module Not Found';
    summary = `Cannot find module '${match?.[1]}'`;
  } else if (patterns.exportError.test(cleanError)) {
    const match = cleanError.match(patterns.exportError);
    title = 'Export Error';
    summary = `'${match?.[1]}' is not exported from '${match?.[2]}'`;
  } else if (patterns.parsingError.test(cleanError) || patterns.unterminated.test(cleanError)) {
    title = 'Syntax Error';
    summary = 'The generated code has a syntax error (likely unterminated string or invalid character)';
  } else if (patterns.syntaxError.test(cleanError)) {
    const match = cleanError.match(patterns.syntaxError);
    title = 'Syntax Error';
    summary = match?.[1] || 'Invalid syntax in the code';
  } else if (patterns.typeError.test(cleanError)) {
    const match = cleanError.match(patterns.typeError);
    title = 'Type Error';
    summary = match?.[1] || 'Type error occurred';
  } else if (patterns.referenceError.test(cleanError)) {
    const match = cleanError.match(patterns.referenceError);
    title = 'Reference Error';
    summary = match?.[1] || 'Undefined reference';
  } else if (patterns.networkError.test(cleanError) || patterns.promiseRejection.test(cleanError)) {
    title = 'Network Error';
    summary = 'Failed to connect. The server may be down or unreachable.';
    isFixable = false;
  } else if (patterns.buildError.test(cleanError)) {
    const match = cleanError.match(patterns.buildError);
    summary = match?.[1] || 'Build failed';
    // Truncate very long messages
    if (summary.length > 150) {
      summary = summary.substring(0, 150) + '...';
    }
  } else {
    // Fallback: take first meaningful line and truncate
    const lines = cleanError.split('\n').filter(l => l.trim().length > 0);
    const firstLine = lines[0] || 'Unknown error';
    summary = firstLine.length > 150 ? firstLine.substring(0, 150) + '...' : firstLine;
  }

  return { title, summary, file, line, isFixable };
}

/**
 * Extract the core error message from a full error string
 * This provides a user-friendly summary while preserving the full error for the LLM
 * @deprecated Use formatErrorForDisplay instead
 */
export function formatUserFriendlyError(fullError: string): {
  title: string;
  summary: string;
  file?: string;
  line?: number;
} {
  const result = formatErrorForDisplay(fullError);
  return { title: result.title, summary: result.summary, file: result.file, line: result.line };
}

/**
 * Check if an error message is too long for comfortable display
 */
export function isLongError(error: string, threshold = 200): boolean {
  return error.length > threshold;
}

/**
 * Check if a message content looks like a raw error that needs cleanup
 */
function looksLikeRawError(content: string): boolean {
  // Check for common raw error indicators
  const rawErrorIndicators = [
    /node_modules\//,           // Stack traces with node_modules
    /at\s+\w+\s+\(/,            // Stack trace format "at FunctionName ("
    /\\u001b\[/,                // ANSI escape codes (escaped)
    /\u001b\[/,                 // ANSI escape codes (literal)
    /"gip":true/,               // Next.js internal error format
    /"scriptLoader":\[/,        // Next.js internal error format
    /<\/script><\/body><\/html>/, // HTML fragments from errors
    /DevServer\.\w+\(/,         // Next.js DevServer references
    /\.js:\d+:\d+\)\s*$/m,      // JS file:line:col format at end of line
  ];
  
  return rawErrorIndicators.some(pattern => pattern.test(content));
}

/**
 * Clean up a chat message content if it looks like a raw error
 * Returns a user-friendly version for display
 */
export function cleanMessageContent(content: string): string {
  // Strip ANSI codes first
  let cleaned = stripAnsiCodes(content);
  
  // Remove <details> blocks (they're for LLM context, not user display)
  cleaned = cleaned.replace(/<details>[\s\S]*?<\/details>/g, '').trim();
  
  // Check if this looks like a raw error that needs cleanup
  if (!looksLikeRawError(cleaned)) {
    return cleaned;
  }
  
  // Check if it's a "Fix this error" message
  const isFixRequest = cleaned.toLowerCase().startsWith('fix this error');
  
  // Extract the error info
  const errorInfo = formatErrorForDisplay(cleaned);
  
  // Try to extract file location from the raw content
  const fileMatch = cleaned.match(/File:\s*([^\n]+)/);
  const file = fileMatch ? fileMatch[1].trim() : errorInfo.file;
  
  if (isFixRequest) {
    // Format as a clean fix request
    let result = `Fix this error: **${errorInfo.title}**\n\n${errorInfo.summary}`;
    if (file) {
      result += `\n\nFile: \`${file}${errorInfo.line ? `:${errorInfo.line}` : ''}\``;
    }
    return result;
  }
  
  // For other error messages, just return the cleaned summary
  let result = `**${errorInfo.title}**\n\n${errorInfo.summary}`;
  if (file) {
    result += `\n\nFile: \`${file}${errorInfo.line ? `:${errorInfo.line}` : ''}\``;
  }
  return result;
}
