/**
 * Path Utilities for Fallback Handlers
 * 
 * Common utilities for normalizing and matching file paths.
 */

import type { FallbackContext } from './types';

/**
 * Normalize a file path for comparison
 */
export function normalizeFilePath(filePath: string): string {
  return filePath
    .replace(/^\.\//, '')           // Remove leading ./
    .replace(/^\//, '')             // Remove leading /
    .replace(/\\/g, '/')            // Normalize backslashes
    .replace(/\/+/g, '/');          // Remove duplicate slashes
}

/**
 * Find a matching file from existing code
 */
export function findMatchingFileInContext(
  errorFile: string | undefined,
  context: FallbackContext['context']
): string | null {
  if (!errorFile || !context.existingCode?.files) {
    return null;
  }
  
  // Normalize the error file path
  const normalizedErrorFile = normalizeFilePath(errorFile).toLowerCase();
  
  // Try exact match first (case-insensitive)
  const exactMatch = context.existingCode.files.find(f => 
    normalizeFilePath(f.path).toLowerCase() === normalizedErrorFile
  );
  if (exactMatch) {
    return exactMatch.path;
  }
  
  // Try ends-with match (handles cases where error has partial path)
  const endsWithMatch = context.existingCode.files.find(f => {
    const normalizedPath = normalizeFilePath(f.path).toLowerCase();
    return normalizedPath.endsWith(normalizedErrorFile) ||
           normalizedErrorFile.endsWith(normalizedPath);
  });
  if (endsWithMatch) {
    return endsWithMatch.path;
  }
  
  // Try matching by filename only
  const errorFileName = normalizedErrorFile.split('/').pop();
  if (errorFileName) {
    const fileNameMatch = context.existingCode.files.find(f => 
      f.path.split('/').pop()?.toLowerCase() === errorFileName
    );
    if (fileNameMatch) {
      return fileNameMatch.path;
    }
  }
  
  return null;
}

/**
 * Get target file path, with normalization and fallback
 */
export function getTargetFilePath(
  errorFile: string | undefined,
  context?: FallbackContext['context'],
  defaultPath: string = 'app/page.tsx'
): string {
  if (!errorFile) {
    return defaultPath;
  }
  
  // First try to match against existing files
  if (context) {
    const matchedFile = findMatchingFileInContext(errorFile, context);
    if (matchedFile) {
      return matchedFile;
    }
  }
  
  // Normalize and return the error file path
  return normalizeFilePath(errorFile);
}

/**
 * Extract file path from error message/stack trace
 */
export function extractFileFromError(errorMessage: string): { file?: string; line?: number } {
  // Common patterns for extracting file paths from error messages
  const patterns = [
    // webpack style: ./app/page.tsx:10:5
    /\.\/([a-zA-Z0-9_\-\/\.]+\.[tj]sx?):(\d+)(?::\d+)?/,
    // Stack trace style: at Component (app/page.tsx:10:5)
    /at [^(]+ \((?:webpack[^)]*\/)?([a-zA-Z0-9_\-\/\.]+\.[tj]sx?):(\d+)(?::\d+)?\)/,
    // Simple file:line format: components/filter-bar.tsx (64:5)
    /([a-zA-Z0-9_\-\/\.]+\.[tj]sx?)\s*\((\d+):\d+\)/,
    // in file.tsx
    /in ['"]?([a-zA-Z0-9_\-\/\.]+\.[tj]sx?)['"]?/i,
    // File: app/page.tsx:10
    /File:\s*([a-zA-Z0-9_\-\/\.]+\.[tj]sx?)(?::(\d+))?/i,
  ];
  
  for (const pattern of patterns) {
    const match = errorMessage.match(pattern);
    if (match) {
      return {
        file: normalizeFilePath(match[1]),
        line: match[2] ? parseInt(match[2], 10) : undefined,
      };
    }
  }
  
  return {};
}
