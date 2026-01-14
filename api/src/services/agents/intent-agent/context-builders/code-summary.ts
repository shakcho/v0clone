/**
 * Code Summary Builder
 * 
 * Builds a summary of existing code for context.
 * Includes pattern detection for database connections, environment variables, etc.
 */

import type { AgentContext } from '../../types';

/**
 * Patterns to detect in files for better context understanding
 */
const IMPORTANT_PATTERNS = {
  databaseConnection: [
    /DATABASE_URL/i,
    /connectionString/i,
    /postgres(ql)?:\/\//i,
    /process\.env\.(DATABASE|DB)/i,
    /new Client\(/i,
    /prisma/i,
    /drizzle/i,
  ],
  envFile: [
    /\.env/i,
  ],
  apiConfig: [
    /API_KEY/i,
    /API_URL/i,
    /BASE_URL/i,
    /fetch\(/i,
  ],
} as const;

/**
 * Build a summary of existing code for context
 */
export function buildExistingCodeSummary(context: AgentContext): string {
  if (!context.existingCode?.files?.length) {
    return 'No existing code - this is a new project.';
  }
  
  const files = context.existingCode.files;
  const parts = [
    `Existing code has ${files.length} file(s):`,
  ];
  
  // Analyze each file for important patterns
  const filesWithPatterns: Array<{
    path: string;
    size: number;
    patterns: string[];
  }> = [];
  
  for (const file of files) {
    const detectedPatterns = detectPatterns(file.content);
    filesWithPatterns.push({
      path: file.path,
      size: file.content.length,
      patterns: detectedPatterns,
    });
  }
  
  // List files with their detected patterns
  for (const file of filesWithPatterns) {
    if (file.patterns.length > 0) {
      parts.push(`- ${file.path} (${file.size} chars) [CONTAINS: ${file.patterns.join(', ')}]`);
    } else {
      parts.push(`- ${file.path} (${file.size} chars)`);
    }
  }
  
  // Add a summary of where key patterns were found
  const dbFiles = filesWithPatterns.filter(f => f.patterns.includes('DATABASE_CONNECTION'));
  const envFiles = filesWithPatterns.filter(f => f.patterns.includes('ENV_FILE') || f.path.includes('.env'));
  
  if (dbFiles.length > 0 || envFiles.length > 0) {
    parts.push('');
    parts.push('### Key Configuration Files:');
    
    if (envFiles.length > 0) {
      parts.push(`- **Environment files**: ${envFiles.map(f => f.path).join(', ')}`);
      parts.push('  → Database connection strings are typically configured here');
    }
    
    if (dbFiles.length > 0) {
      parts.push(`- **Files using database connections**: ${dbFiles.map(f => f.path).join(', ')}`);
    }
  }
  
  return parts.join('\n');
}

/**
 * Detect important patterns in file content
 */
function detectPatterns(content: string): string[] {
  const patterns: string[] = [];
  
  // Check for database connection patterns
  for (const pattern of IMPORTANT_PATTERNS.databaseConnection) {
    if (pattern.test(content)) {
      patterns.push('DATABASE_CONNECTION');
      break;
    }
  }
  
  // Check for env file patterns
  for (const pattern of IMPORTANT_PATTERNS.envFile) {
    if (pattern.test(content)) {
      patterns.push('ENV_FILE');
      break;
    }
  }
  
  // Check for API config patterns
  for (const pattern of IMPORTANT_PATTERNS.apiConfig) {
    if (pattern.test(content)) {
      patterns.push('API_CONFIG');
      break;
    }
  }
  
  return patterns;
}
