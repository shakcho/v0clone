/**
 * Centralized Logging with Pino
 * 
 * Provides structured logging with different transports:
 * - Main logger: outputs to console (pretty printed in dev)
 * - Preview logger: outputs to file (logs/preview.log)
 */

import pino from 'pino';
import { join } from 'node:path';
import { mkdir, appendFile } from 'node:fs/promises';
import { existsSync, mkdirSync, createWriteStream } from 'node:fs';

// Log directory and file paths
const LOG_DIR = join(process.cwd(), 'logs');
const PREVIEW_LOG_FILE = join(LOG_DIR, 'preview.log');

// Ensure log directory exists synchronously for immediate use
try {
  if (!existsSync(LOG_DIR)) {
    mkdirSync(LOG_DIR, { recursive: true });
  }
} catch {
  // Will be created async if sync fails
}

// Environment detection
const isDev = process.env.NODE_ENV !== 'production';

/**
 * Main application logger - outputs to console
 * Uses pino-pretty in development for readable output
 */
export const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  timestamp: pino.stdTimeFunctions.isoTime,
  transport: isDev
    ? {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'HH:MM:ss',
          ignore: 'pid,hostname',
        },
      }
    : undefined,
});

/**
 * Preview logger - outputs to file
 * All preview-related logs go here to keep main logs clean
 * 
 * Note: We use a file stream directly instead of transport targets
 * because transport targets don't allow custom formatters
 */
const previewStream = createWriteStream(PREVIEW_LOG_FILE, { flags: 'a' });

export const previewLogger = pino(
  {
    level: 'trace', // Capture all levels in file
    timestamp: pino.stdTimeFunctions.isoTime,
  },
  previewStream
);

/**
 * Create a child logger with a specific scope/module name
 */
export function createLogger(scope: string): pino.Logger {
  return logger.child({ scope });
}

/**
 * Create a preview child logger with generation context
 */
export function createPreviewLogger(generationId: string): pino.Logger {
  const shortId = generationId.slice(0, 8);
  return previewLogger.child({ 
    scope: 'preview',
    generationId: shortId,
  });
}

/**
 * Utility to ensure log directory exists (call on startup)
 */
export async function initializeLogging(): Promise<void> {
  if (!existsSync(LOG_DIR)) {
    await mkdir(LOG_DIR, { recursive: true });
  }
  logger.info({ logDir: LOG_DIR }, 'Logging initialized');
}

// Export types for convenience
export type Logger = pino.Logger;

// Default export
export default logger;
