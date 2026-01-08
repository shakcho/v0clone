'use client';

import { useEffect } from 'react';

/**
 * Parse error message to extract additional context
 */
function parseErrorDetails(error: Error): { details?: string; type: string } {
  const message = error.message || '';
  
  // Check for import/export errors
  if (message.includes('is not exported from') || message.includes('Attempted import error')) {
    const match = message.match(/'([^']+)'\s+is not exported from\s+'([^']+)'/);
    if (match) {
      return {
        type: 'module',
        details: `Check that '${match[1]}' is properly exported from '${match[2]}'. It might be a named export vs default export issue.`
      };
    }
  }
  
  // Check for "is not a function" errors
  if (message.includes('is not a function')) {
    const match = message.match(/(\w+)\s+is not a function/);
    if (match) {
      return {
        type: 'runtime',
        details: `The variable '${match[1]}' exists but is not a function. Check if the import is correct.`
      };
    }
  }
  
  // Check for "is not defined" errors
  if (message.includes('is not defined')) {
    const match = message.match(/(\w+)\s+is not defined/);
    if (match) {
      return {
        type: 'runtime',
        details: `The variable '${match[1]}' is not defined. Check if it's imported or declared.`
      };
    }
  }
  
  // Check for "Cannot read properties" errors
  if (message.includes('Cannot read properties')) {
    return {
      type: 'runtime',
      details: 'An object is undefined when trying to access its property. Check null/undefined handling.'
    };
  }
  
  // Check for React component errors
  if (message.includes('Element type is invalid')) {
    return {
      type: 'runtime',
      details: 'A component is not being imported correctly. Check default vs named exports.'
    };
  }
  
  return { type: 'runtime' };
}

/**
 * Extract file information from error stack
 */
function extractFileFromStack(stack: string | undefined): { file?: string; line?: number; column?: number } {
  if (!stack) return {};
  
  // Look for file patterns in stack trace
  const patterns = [
    // webpack style: ./app/page.tsx:10:5
    /\.\/([a-zA-Z0-9_\-\/\.]+\.[tj]sx?):(\d+):(\d+)/,
    // at Component (file.tsx:10:5)
    /at [^(]+ \((?:webpack[^)]*\/)?([a-zA-Z0-9_\-\/\.]+\.[tj]sx?):(\d+):(\d+)\)/,
    // file.tsx:10:5
    /([a-zA-Z0-9_\-\/\.]+\.[tj]sx?):(\d+):(\d+)/,
  ];
  
  for (const pattern of patterns) {
    const match = stack.match(pattern);
    if (match) {
      return {
        file: match[1],
        line: parseInt(match[2]),
        column: parseInt(match[3]),
      };
    }
  }
  
  return {};
}

export function ErrorReporter() {
  useEffect(() => {
    // Handle uncaught errors
    const handleError = (event: ErrorEvent) => {
      console.log('[ErrorReporter] Caught error:', event.error);
      
      const error = event.error instanceof Error ? event.error : new Error(event.message);
      const { details, type } = parseErrorDetails(error);
      const fileInfo = extractFileFromStack(error.stack);
      
      // Report to parent window (if in iframe)
      if (window.parent !== window) {
        window.parent.postMessage({
          type: 'preview-error',
          error: {
            type: type,
            message: event.message || event.error?.message || 'Unknown error',
            file: event.filename || fileInfo.file,
            line: event.lineno || fileInfo.line,
            column: event.colno || fileInfo.column,
            stack: event.error?.stack,
            details: details,
          }
        }, '*');
      }
    };

    // Handle unhandled promise rejections
    const handleRejection = (event: PromiseRejectionEvent) => {
      console.log('[ErrorReporter] Caught rejection:', event.reason);
      
      const error = event.reason;
      const isError = error instanceof Error;
      const message = isError ? error.message : String(error);
      const { details, type } = isError ? parseErrorDetails(error) : { details: undefined, type: 'runtime' };
      const fileInfo = isError ? extractFileFromStack(error.stack) : {};
      
      if (window.parent !== window) {
        window.parent.postMessage({
          type: 'preview-error',
          error: {
            type: type,
            message: `Unhandled Promise Rejection: ${message}`,
            stack: isError ? error.stack : undefined,
            file: fileInfo.file,
            line: fileInfo.line,
            column: fileInfo.column,
            details: details,
          }
        }, '*');
      }
    };

    window.addEventListener('error', handleError);
    window.addEventListener('unhandledrejection', handleRejection);

    return () => {
      window.removeEventListener('error', handleError);
      window.removeEventListener('unhandledrejection', handleRejection);
    };
  }, []);

  return null;
}

