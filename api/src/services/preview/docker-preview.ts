import { spawn, ChildProcess, exec } from 'node:child_process';
import { promisify } from 'node:util';
import { hostname } from 'node:os';
import { mkdir, writeFile, rm, cp, readdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { existsSync } from 'node:fs';
import type { GeneratedCode } from '../../types';
import { supabase } from '../../db/client';

const execAsync = promisify(exec);

// ESM-compatible __dirname
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Unique identifier for this node (just hostname - survives restarts)
// The PID is tracked separately per session for process management
const NODE_ID = hostname();

interface PreviewError {
  type: 'build' | 'runtime' | 'module';
  message: string;
  file?: string;
  line?: number;
  timestamp: Date;
  stack?: string;
  componentStack?: string;
  details?: string; // Additional context for the AI to understand the error
}

interface PreviewSession {
  id: string;
  generationId: string;
  port: number;
  status: 'starting' | 'running' | 'stopped' | 'error';
  url?: string;
  process?: ChildProcess;
  dir: string;
  startedAt: Date;
  lastAccessedAt: Date;
  buildError?: PreviewError;
  buildOutput: string[];
  pid?: number;
}

// In-memory cache of active sessions on THIS node (for process references)
const localSessions = new Map<string, PreviewSession>();

// Resource management configuration
const CONFIG = {
  MAX_CONCURRENT_SESSIONS_PER_NODE: 5,  // Maximum sessions per node
  MAX_TOTAL_SESSIONS: 20,               // Maximum sessions across all nodes
  SESSION_TIMEOUT_MS: 30 * 60 * 1000,   // 30 minutes of inactivity before auto-cleanup
  CLEANUP_INTERVAL_MS: 5 * 60 * 1000,   // Check for stale sessions every 5 minutes
  PORT_RANGE_START: 3100,
  PORT_RANGE_END: 3300,
};

// Port allocation (local tracking for quick checks)
let nextPort = CONFIG.PORT_RANGE_START;
const usedPorts = new Set<number>();

// Paths
const TEMPLATE_DIR = join(dirname(dirname(dirname(__dirname))), 'preview-template');
const PREVIEW_BASE_DIR = join(process.cwd(), '.previews');

// Cleanup interval reference
let cleanupInterval: NodeJS.Timeout | null = null;

/**
 * Initialize the preview system - recovers existing sessions and cleans up truly orphaned resources
 */
export async function initializePreviewSystem(): Promise<void> {
  console.log(`[Preview] Initializing preview system for node: ${NODE_ID}`);
  
  // First, sync used ports and recover active sessions from database
  await recoverActiveSessions();
  
  // Clean up only sessions that are marked as running but their process is dead
  await cleanupDeadSessions();
  
  // Clean up preview directories that don't have a database record
  await cleanupOrphanedDirectories();
  
  // Start the cleanup interval
  startCleanupInterval();
  
  console.log(`[Preview] Preview system initialized for node: ${NODE_ID}`);
}

/**
 * Recover active sessions from database on startup
 * This allows sessions to survive server restarts
 */
async function recoverActiveSessions(): Promise<void> {
  try {
    const { data, error } = await supabase
      .from('preview_sessions')
      .select('*')
      .eq('node_id', NODE_ID)
      .in('status', ['starting', 'running']);
    
    if (error) {
      console.error('[Preview] Failed to recover sessions:', error);
      return;
    }
    
    if (!data || (data as unknown[]).length === 0) {
      console.log('[Preview] No sessions to recover');
      return;
    }
    
    const sessions = data as Array<{
      id: string;
      generation_id: string;
      port: number;
      pid: number;
      status: string;
      url: string;
      dir: string;
      started_at: string;
      last_accessed_at: string;
    }>;
    
    console.log(`[Preview] Found ${sessions.length} sessions to recover`);
    
    for (const row of sessions) {
      // Check if the process is still running
      const isRunning = row.pid ? isProcessRunning(row.pid) : false;
      
      if (isRunning) {
        // Process is still running - recover it
        console.log(`[Preview] Recovering active session ${row.generation_id.slice(0, 8)} on port ${row.port}`);
        
        // Add to local sessions cache (without process reference - we can't recover that)
        localSessions.set(row.generation_id, {
          id: row.id,
          generationId: row.generation_id,
          port: row.port,
          status: 'running',
          url: row.url,
          dir: row.dir,
          startedAt: new Date(row.started_at),
          lastAccessedAt: new Date(row.last_accessed_at),
          buildOutput: [],
          pid: row.pid,
        });
        
        usedPorts.add(row.port);
      } else {
        // Process is dead - mark session as stopped
        console.log(`[Preview] Session ${row.generation_id.slice(0, 8)} process ${row.pid} is dead, marking as stopped`);
        
        await supabase
          .from('preview_sessions')
          .update({ 
            status: 'stopped', 
            error_message: 'Process terminated (server restart recovery)',
          })
          .eq('id', row.id);
      }
    }
    
    console.log(`[Preview] Recovered ${localSessions.size} active sessions`);
  } catch (e) {
    console.error('[Preview] Error recovering sessions:', e);
  }
}

/**
 * Check if a process with given PID is still running
 */
function isProcessRunning(pid: number): boolean {
  try {
    // Sending signal 0 checks if process exists without killing it
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Clean up sessions marked as running but whose process is actually dead
 */
async function cleanupDeadSessions(): Promise<void> {
  try {
    const { data, error } = await supabase
      .from('preview_sessions')
      .select('id, generation_id, node_id, port, pid')
      .in('status', ['starting', 'running']);
    
    if (error) {
      console.error('[Preview] Failed to query sessions:', error);
      return;
    }
    
    if (!data || (data as unknown[]).length === 0) return;
    
    const sessions = data as Array<{
      id: string;
      generation_id: string;
      node_id: string;
      port: number;
      pid: number;
    }>;
    
    let cleanedCount = 0;
    
    for (const row of sessions) {
      // Only check sessions from THIS node
      if (row.node_id !== NODE_ID) {
        // Just sync the port as used
        usedPorts.add(row.port);
        continue;
      }
      
      // Check if process is running
      if (!row.pid || !isProcessRunning(row.pid)) {
        console.log(`[Preview] Cleaning dead session ${row.generation_id.slice(0, 8)} (process ${row.pid} not running)`);
        
        // Mark as stopped in database
        await supabase
          .from('preview_sessions')
          .update({ 
            status: 'stopped',
            error_message: 'Process not running (cleaned up on startup)',
          })
          .eq('id', row.id);
        
        cleanedCount++;
      } else {
        usedPorts.add(row.port);
      }
    }
    
    if (cleanedCount > 0) {
      console.log(`[Preview] Cleaned up ${cleanedCount} dead sessions`);
    }
  } catch (e) {
    console.error('[Preview] Error cleaning dead sessions:', e);
  }
}

/**
 * Clean up orphaned preview directories (directories without active sessions)
 */
async function cleanupOrphanedDirectories(): Promise<void> {
  try {
    if (!existsSync(PREVIEW_BASE_DIR)) {
      return;
    }
    
    const dirs = await readdir(PREVIEW_BASE_DIR);
    
    if (dirs.length === 0) return;
    
    // Get all generation IDs that have active sessions
    const { data, error } = await supabase
      .from('preview_sessions')
      .select('generation_id, dir')
      .in('status', ['starting', 'running']);
    
    if (error) {
      console.error('[Preview] Failed to query active sessions for directory cleanup:', error);
      return;
    }
    
    const activeDirs = new Set<string>();
    if (data) {
      for (const row of data as Array<{ generation_id: string; dir: string }>) {
        // Add both the generation ID (dir name) and the full dir path
        activeDirs.add(row.generation_id);
        if (row.dir) {
          activeDirs.add(row.dir);
        }
      }
    }
    
    let cleanedCount = 0;
    
    for (const dir of dirs) {
      const fullPath = join(PREVIEW_BASE_DIR, dir);
      
      // Only clean up if this directory is NOT associated with an active session
      if (!activeDirs.has(dir) && !activeDirs.has(fullPath)) {
        try {
          await rm(fullPath, { recursive: true, force: true });
          console.log(`[Preview] Cleaned up orphaned directory: ${dir}`);
          cleanedCount++;
        } catch (e) {
          console.error(`[Preview] Failed to clean up ${dir}:`, e);
        }
      }
    }
    
    if (cleanedCount > 0) {
      console.log(`[Preview] Cleaned up ${cleanedCount} orphaned directories (kept ${dirs.length - cleanedCount} active)`);
    }
  } catch (e) {
    console.error('[Preview] Failed to cleanup orphaned directories:', e);
  }
}

/**
 * Start the periodic cleanup interval
 */
function startCleanupInterval(): void {
  if (cleanupInterval) {
    clearInterval(cleanupInterval);
  }
  
  cleanupInterval = setInterval(() => {
    cleanupStaleSessions();
  }, CONFIG.CLEANUP_INTERVAL_MS);
  
  // Don't prevent the process from exiting
  cleanupInterval.unref();
}

/**
 * Clean up stale sessions (sessions that haven't been accessed recently)
 * This runs across ALL nodes to handle cleanup of crashed nodes
 */
async function cleanupStaleSessions(): Promise<void> {
  const staleThreshold = new Date(Date.now() - CONFIG.SESSION_TIMEOUT_MS).toISOString();
  
  try {
    // Find stale sessions from the database
    const { data, error } = await supabase
      .from('preview_sessions')
      .select('id, generation_id, node_id, port, pid')
      .in('status', ['starting', 'running'])
      .lt('last_accessed_at', staleThreshold);
    
    if (error) {
      console.error('[Preview] Failed to query stale sessions:', error);
      return;
    }
    
    if (!data || (data as unknown[]).length === 0) return;
    
    const staleData = data as Array<{ id: string; generation_id: string; node_id: string; port: number; pid: number }>;
    console.log(`[Preview] Found ${staleData.length} stale sessions to clean up`);
    
    for (const row of staleData) {
      // Only kill processes from THIS node
      if (row.node_id === NODE_ID) {
        await stopPreview(row.generation_id);
      } else {
        // For other nodes, just mark as stopped (their process died with the node)
        await supabase
          .from('preview_sessions')
          .update({ status: 'stopped', stopped_at: new Date().toISOString() })
          .eq('id', row.id);
        
        usedPorts.delete(row.port);
      }
    }
  } catch (e) {
    console.error('[Preview] Error cleaning stale sessions:', e);
  }
}

/**
 * Enforce maximum concurrent sessions limit by stopping oldest sessions
 */
async function enforceSessionLimit(): Promise<void> {
  // Check local limit first
  if (localSessions.size >= CONFIG.MAX_CONCURRENT_SESSIONS_PER_NODE) {
    // Find oldest local session
    let oldestId: string | null = null;
    let oldestTime = Date.now();
    
    for (const [id, session] of localSessions) {
      if (session.lastAccessedAt.getTime() < oldestTime) {
        oldestTime = session.lastAccessedAt.getTime();
        oldestId = id;
      }
    }
    
    if (oldestId) {
      console.log(`[Preview] Max local sessions reached (${CONFIG.MAX_CONCURRENT_SESSIONS_PER_NODE}), stopping oldest: ${oldestId.slice(0, 8)}`);
      await stopPreview(oldestId);
    }
  }
  
  // Also check global limit
  try {
    const { data, error } = await supabase
      .from('preview_sessions')
      .select('id, generation_id, node_id, last_accessed_at')
      .in('status', ['starting', 'running'])
      .order('last_accessed_at', { ascending: true });
    
    if (error || !data) return;
    
    const activeData = data as Array<{ id: string; generation_id: string; node_id: string; last_accessed_at: string }>;
    
    if (activeData.length >= CONFIG.MAX_TOTAL_SESSIONS) {
      // Stop oldest session (prefer stopping on this node if possible)
      const ourOldest = activeData.find(s => s.node_id === NODE_ID);
      const toStop = ourOldest || activeData[0];
      
      if (toStop && toStop.node_id === NODE_ID) {
        console.log(`[Preview] Max total sessions reached (${CONFIG.MAX_TOTAL_SESSIONS}), stopping: ${toStop.generation_id.slice(0, 8)}`);
        await stopPreview(toStop.generation_id);
      }
    }
  } catch (e) {
    console.error('[Preview] Error enforcing global session limit:', e);
  }
}

/**
 * Update session last accessed time (both local and database)
 */
export async function touchSession(generationId: string): Promise<void> {
  const session = localSessions.get(generationId);
  if (session) {
    session.lastAccessedAt = new Date();
  }
  
  // Also update in database (fire and forget)
  supabase
    .from('preview_sessions')
    .update({ last_accessed_at: new Date().toISOString() })
    .eq('generation_id', generationId)
    .eq('node_id', NODE_ID)
    .then(() => {});
}

/**
 * Check if a port is available
 */
async function isPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close();
      resolve(true);
    });
    server.listen(port);
  });
}

/**
 * Allocate an available port
 */
async function allocatePort(): Promise<number> {
  const maxAttempts = CONFIG.PORT_RANGE_END - CONFIG.PORT_RANGE_START;
  
  for (let i = 0; i < maxAttempts; i++) {
    const port = nextPort++;
    
    // Wrap around if we exceed the range
    if (nextPort > CONFIG.PORT_RANGE_END) {
      nextPort = CONFIG.PORT_RANGE_START;
    }
    
    if (usedPorts.has(port)) continue;
    
    if (await isPortAvailable(port)) {
      usedPorts.add(port);
      return port;
    }
  }
  throw new Error('Could not find an available port');
}

/**
 * Release a port back to the pool
 */
function releasePort(port: number): void {
  usedPorts.delete(port);
}

/**
 * Start a preview server for a generation
 */
export async function startPreview(generationId: string, generatedCode: GeneratedCode): Promise<PreviewSession> {
  // Check if already running on THIS node
  const existingLocal = localSessions.get(generationId);
  if (existingLocal && existingLocal.status === 'running') {
    await touchSession(generationId);
    return existingLocal;
  }

  // Check if running on ANY node
  const { data: existingDb } = await supabase
    .from('preview_sessions')
    .select('*')
    .eq('generation_id', generationId)
    .in('status', ['starting', 'running'])
    .single();
  
  if (existingDb) {
    const dbSession = existingDb as Record<string, unknown>;
    // If running on another node, return the session info
    if (dbSession.node_id !== NODE_ID && dbSession.status === 'running') {
      return {
        id: String(dbSession.id),
        generationId,
        port: Number(dbSession.port),
        status: 'running',
        url: String(dbSession.url),
        dir: '',
        startedAt: new Date(String(dbSession.started_at)),
        lastAccessedAt: new Date(String(dbSession.last_accessed_at)),
        buildOutput: [],
      };
    }
    // If on this node, stop it first
    if (dbSession.node_id === NODE_ID) {
      await stopPreview(generationId);
    }
  }

  // Enforce session limit before creating new one
  await enforceSessionLimit();

  const port = await allocatePort();
  const previewDir = join(PREVIEW_BASE_DIR, generationId);

  const now = new Date();
  const session: PreviewSession = {
    id: generationId,
    generationId,
    port,
    status: 'starting',
    dir: previewDir,
    startedAt: now,
    lastAccessedAt: now,
    buildOutput: [],
  };

  // Store in database first (use upsert to handle restarting stopped sessions)
  const { error: upsertError } = await supabase
    .from('preview_sessions')
    .upsert({
      generation_id: generationId,
      node_id: NODE_ID,
      port,
      status: 'starting',
      started_at: now.toISOString(),
      last_accessed_at: now.toISOString(),
      stopped_at: null,
      error_type: null,
      error_message: null,
      error_file: null,
      error_line: null,
      pid: null,
    }, {
      onConflict: 'generation_id,node_id',
    });
  
  if (upsertError) {
    releasePort(port);
    throw new Error(`Failed to create preview session: ${upsertError.message}`);
  }

  localSessions.set(generationId, session);

  try {
    // Setup project from template + generated files
    await setupProject(previewDir, generatedCode);

    // Start Next.js dev server
    const proc = spawn('npm', ['run', 'dev', '--', '-p', port.toString()], {
      cwd: previewDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PORT: port.toString(),
        NODE_ENV: 'development',
      },
    });

    session.process = proc;
    session.pid = proc.pid;

    // Update PID in database
    if (proc.pid) {
      supabase
        .from('preview_sessions')
        .update({ pid: proc.pid })
        .eq('generation_id', generationId)
        .eq('node_id', NODE_ID)
        .then(() => {});
    }

    // Log output
    proc.stdout?.on('data', (data) => {
      const output = data.toString();
      console.log(`[Preview ${generationId.slice(0, 8)}] ${output}`);
      
      // Store build output (last 50 lines)
      session.buildOutput.push(output);
      if (session.buildOutput.length > 50) {
        session.buildOutput.shift();
      }
      
      // Parse for errors
      const error = parseBuildError(output);
      if (error) {
        session.buildError = error;
        console.log(`[Preview ${generationId.slice(0, 8)}] Error detected:`, error.message);
      }
      
      // Detect when server is ready
      if (output.includes('Ready') || output.includes('started server') || output.includes('Local:')) {
        session.status = 'running';
        session.url = `http://localhost:${port}`;
        
        // Update database
        supabase
          .from('preview_sessions')
          .update({ status: 'running', url: session.url })
          .eq('generation_id', generationId)
          .eq('node_id', NODE_ID)
          .then(() => {});
      }
    });

    proc.stderr?.on('data', (data) => {
      const output = data.toString();
      console.error(`[Preview ${generationId.slice(0, 8)} ERR] ${output}`);
      
      // Store error output
      session.buildOutput.push(output);
      if (session.buildOutput.length > 50) {
        session.buildOutput.shift();
      }
      
      // Parse for errors
      const error = parseBuildError(output);
      if (error) {
        session.buildError = error;
        console.log(`[Preview ${generationId.slice(0, 8)}] Error detected:`, error.message);
      }
    });

    proc.on('close', (code) => {
      console.log(`[Preview ${generationId.slice(0, 8)}] Process exited with code ${code}`);
      session.status = 'stopped';
      releasePort(port);
      
      // Update database
      supabase
        .from('preview_sessions')
        .update({ status: 'stopped', stopped_at: new Date().toISOString() })
        .eq('generation_id', generationId)
        .eq('node_id', NODE_ID)
        .then(() => {});
    });

    proc.on('error', (err) => {
      console.error(`[Preview ${generationId.slice(0, 8)}] Process error:`, err);
      session.status = 'error';
      releasePort(port);
      
      // Update database
      supabase
        .from('preview_sessions')
        .update({ status: 'error', error_message: err.message })
        .eq('generation_id', generationId)
        .eq('node_id', NODE_ID)
        .then(() => {});
    });

    // Wait for server to be ready (max 60 seconds)
    await waitForServer(port, 60000);
    
    session.status = 'running';
    session.url = `http://localhost:${port}`;

    return session;
  } catch (error) {
    session.status = 'error';
    releasePort(port);
    throw error;
  }
}

/**
 * Stop a preview server
 */
export async function stopPreview(generationId: string): Promise<void> {
  const session = localSessions.get(generationId);
  
  if (session) {
    // Kill the process
    if (session.process) {
      session.process.kill('SIGTERM');
      
      // Force kill after 5 seconds
      setTimeout(() => {
        if (session.process && !session.process.killed) {
          session.process.kill('SIGKILL');
        }
      }, 5000);
    }

    // Cleanup directory
    try {
      await rm(session.dir, { recursive: true, force: true });
    } catch (e) {
      console.error(`Failed to cleanup preview dir: ${e}`);
    }

    releasePort(session.port);
    localSessions.delete(generationId);
  }
  
  // Update database
  await supabase
    .from('preview_sessions')
    .update({ status: 'stopped', stopped_at: new Date().toISOString() })
    .eq('generation_id', generationId)
    .eq('node_id', NODE_ID);
}

/**
 * Get a session by generation ID (also updates last accessed time)
 * Returns local session if on this node, or fetches from DB if on another node
 */
export async function getSession(generationId: string): Promise<PreviewSession | undefined> {
  // Check local first
  const localSession = localSessions.get(generationId);
  if (localSession) {
    // Verify the process is still running (if we have a PID)
    if (localSession.pid && !isProcessRunning(localSession.pid)) {
      console.log(`[Preview] Session ${generationId.slice(0, 8)} process ${localSession.pid} is dead, marking as stopped`);
      
      // Process died - update database and remove from local
      await supabase
        .from('preview_sessions')
        .update({ 
          status: 'stopped',
          error_message: 'Preview server process terminated unexpectedly',
        })
        .eq('generation_id', generationId);
      
      localSessions.delete(generationId);
      if (localSession.port) {
        usedPorts.delete(localSession.port);
      }
      
      return undefined;
    }
    
    await touchSession(generationId);
    return localSession;
  }
  
  // Check database for sessions on other nodes
  const { data } = await supabase
    .from('preview_sessions')
    .select('*')
    .eq('generation_id', generationId)
    .in('status', ['starting', 'running'])
    .single();
  
  if (data) {
    const dbSession = data as Record<string, unknown>;
    const pid = dbSession.pid ? Number(dbSession.pid) : undefined;
    const nodeId = String(dbSession.node_id);
    
    // If this is our node and we don't have it in memory, the process might be dead
    if (nodeId === NODE_ID) {
      if (pid && !isProcessRunning(pid)) {
        console.log(`[Preview] DB session ${generationId.slice(0, 8)} process ${pid} is dead, marking as stopped`);
        
        await supabase
          .from('preview_sessions')
          .update({ 
            status: 'stopped',
            error_message: 'Preview server process not found',
          })
          .eq('generation_id', generationId);
        
        return undefined;
      }
    }
    
    return {
      id: String(dbSession.id),
      generationId,
      port: Number(dbSession.port),
      status: dbSession.status as PreviewSession['status'],
      url: dbSession.url ? String(dbSession.url) : undefined,
      dir: '',
      startedAt: new Date(String(dbSession.started_at)),
      lastAccessedAt: new Date(String(dbSession.last_accessed_at)),
      buildOutput: [],
      pid,
      buildError: dbSession.error_message ? {
        type: (dbSession.error_type as PreviewError['type']) || 'build',
        message: String(dbSession.error_message),
        file: dbSession.error_file ? String(dbSession.error_file) : undefined,
        line: dbSession.error_line ? Number(dbSession.error_line) : undefined,
        timestamp: new Date(),
      } : undefined,
    };
  }
  
  return undefined;
}

/**
 * Get all active sessions (from database - across all nodes)
 */
export async function getAllSessions(): Promise<PreviewSession[]> {
  const { data, error } = await supabase
    .from('preview_sessions')
    .select('*')
    .in('status', ['starting', 'running'])
    .order('started_at', { ascending: false });
  
  if (error || !data) return [];
  
  return (data as Array<Record<string, unknown>>).map(row => ({
    id: String(row.id),
    generationId: String(row.generation_id),
    port: Number(row.port),
    status: row.status as PreviewSession['status'],
    url: row.url ? String(row.url) : undefined,
    dir: '',
    startedAt: new Date(String(row.started_at)),
    lastAccessedAt: new Date(String(row.last_accessed_at)),
    buildOutput: [],
  }));
}

/**
 * Get error for a session
 */
export function getSessionError(generationId: string): PreviewError | undefined {
  const session = localSessions.get(generationId);
  return session?.buildError;
}

/**
 * Clear error for a session
 */
export async function clearSessionError(generationId: string): Promise<void> {
  const session = localSessions.get(generationId);
  if (session) {
    session.buildError = undefined;
  }
  
  // Also clear in database
  await supabase
    .from('preview_sessions')
    .update({ 
      error_type: null, 
      error_message: null, 
      error_file: null, 
      error_line: null 
    })
    .eq('generation_id', generationId)
    .eq('node_id', NODE_ID);
}

/**
 * Extract detailed error information from Next.js error HTML
 * This parses the HTML response to find error messages, stack traces, and component stacks
 */
function parseNextJsErrorHtml(html: string): {
  message: string;
  file?: string;
  line?: number;
  stack?: string;
  componentStack?: string;
  details?: string;
} {
  let message = 'Runtime error detected';
  let file: string | undefined;
  let line: number | undefined;
  let stack: string | undefined;
  let componentStack: string | undefined;
  let details: string | undefined;

  // Pattern 1: Extract the main error type and message (e.g., "TypeError: X is not a function")
  // Look for common error patterns in various formats
  const errorPatterns = [
    // Standard JS errors with message
    /(TypeError|ReferenceError|SyntaxError|RangeError|Error):\s*([^\n<]+)/i,
    // Export/Import errors
    /Attempted import error:\s*'([^']+)'\s+is not exported from\s+'([^']+)'/i,
    /export\s+'([^']+)'\s+\(imported as\s+'([^']+)'\)\s+was not found in\s+'([^']+)'/i,
    // Module not found with details
    /Module not found:\s*([^\n<]+)/i,
    // Cannot find module
    /Cannot find module\s+'([^']+)'/i,
    // Element type is invalid (React component import issues)
    /Element type is invalid:\s*expected a string[^<\n]*/i,
    // Hooks rules violation
    /(Invalid hook call\.[^<\n]*)/i,
    // Component rendering errors
    /Nothing was returned from render\./i,
    /Objects are not valid as a React child/i,
    // Hydration errors
    /(Hydration failed because[^<\n]*)/i,
    /(Text content does not match[^<\n]*)/i,
  ];

  for (const pattern of errorPatterns) {
    const match = html.match(pattern);
    if (match) {
      if (pattern.source.includes('Attempted import error')) {
        message = `Import Error: '${match[1]}' is not exported from '${match[2]}'. The component may not exist or may not be exported correctly.`;
        details = `Check that '${match[1]}' is properly exported from '${match[2]}'. It might be a named export vs default export issue, or the export name might be different.`;
      } else if (pattern.source.includes("export.*was not found")) {
        message = `Import Error: '${match[1]}' (imported as '${match[2]}') was not found in '${match[3]}'`;
        details = `The module '${match[3]}' exists but doesn't export '${match[1]}'. Check the export name or use the correct import syntax.`;
      } else if (pattern.source.includes('Cannot find module')) {
        message = `Module not found: Cannot find module '${match[1]}'`;
        details = `The module '${match[1]}' doesn't exist. Check the import path or install the package.`;
      } else if (pattern.source.includes('Element type is invalid')) {
        message = match[0].trim();
        details = 'This usually means a component is not being imported correctly, or a default export is being imported as named (or vice versa).';
      } else if (match[2]) {
        message = `${match[1]}: ${match[2].trim()}`;
      } else if (match[1]) {
        message = match[1].trim();
      } else {
        message = match[0].trim();
      }
      break;
    }
  }

  // Pattern 2: Common error patterns with more context
  const contextPatterns = [
    { pattern: /(\w+)\s+is not a function/i, template: (m: RegExpMatchArray) => `TypeError: ${m[1]} is not a function - check if the import is correct and the module exports this as a function` },
    { pattern: /(\w+)\s+is not defined/i, template: (m: RegExpMatchArray) => `ReferenceError: ${m[1]} is not defined - this variable or import doesn't exist in the current scope` },
    { pattern: /Cannot read propert(?:y|ies) of (?:undefined|null)(?: \(reading '([^']+)'\))?/i, template: (m: RegExpMatchArray) => `TypeError: Cannot read properties of undefined${m[1] ? ` (reading '${m[1]}')` : ''} - an object is undefined when you try to access its property` },
    { pattern: /Cannot destructure property '([^']+)' of .* as it is (undefined|null)/i, template: (m: RegExpMatchArray) => `TypeError: Cannot destructure property '${m[1]}' as the object is ${m[2]}` },
  ];

  for (const { pattern, template } of contextPatterns) {
    const match = html.match(pattern);
    if (match) {
      message = template(match);
      break;
    }
  }

  // Pattern 3: Extract file and line number from various formats
  const filePatterns = [
    // webpack style: ./app/page.tsx:10:5
    /\.\/([a-zA-Z0-9_\-\/\.]+\.[tj]sx?):(\d+)(?::\d+)?/,
    // Stack trace style: at Component (app/page.tsx:10:5)
    /at [^(]+ \((?:webpack[^)]*\/)?([a-zA-Z0-9_\-\/\.]+\.[tj]sx?):(\d+)(?::\d+)?\)/,
    // Simple file:line format: components/filter-bar.tsx (64:5)
    /([a-zA-Z0-9_\-\/\.]+\.[tj]sx?)\s*\((\d+):\d+\)/,
    // @ followed by file path
    /@\s*(?:webpack[^/]*\/)?([a-zA-Z0-9_\-\/\.]+\.[tj]sx?):(\d+)/,
    // in 'filepath' format
    /in '([^']+\.[tj]sx?)'/,
  ];

  for (const pattern of filePatterns) {
    const match = html.match(pattern);
    if (match) {
      file = match[1];
      if (match[2]) {
        line = parseInt(match[2]);
      }
      break;
    }
  }

  // Pattern 4: Extract stack trace (multiple lines with "at" prefix or file references)
  const stackMatch = html.match(/(?:at\s+[^\n]+\n?)+/g);
  if (stackMatch) {
    // Clean up the stack trace: decode HTML entities and remove excessive whitespace
    stack = stackMatch
      .join('\n')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .replace(/&#x27;/g, "'")
      .replace(/&quot;/g, '"')
      .trim()
      .split('\n')
      .slice(0, 10) // Limit to first 10 lines
      .join('\n');
  }

  // Pattern 5: Extract React component stack (usually shows the component hierarchy)
  const componentStackPatterns = [
    // React component stack with "in ComponentName" pattern
    /((?:^\s*(?:in|at) [A-Z][a-zA-Z0-9]*(?:\s*\([^)]*\))?\s*$\n?)+)/m,
    // Another format: ComponentName > ChildComponent > ...
    /The above error occurred in (?:the )?<([A-Z][a-zA-Z0-9]*)>/,
  ];

  for (const pattern of componentStackPatterns) {
    const match = html.match(pattern);
    if (match) {
      componentStack = match[1] || match[0];
      break;
    }
  }

  // Pattern 6: Extract import/export specific details
  const importPatterns = [
    /import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g,
    /import\s+(\w+)\s+from\s*['"]([^'"]+)['"]/g,
  ];

  // Look for the specific problematic import if visible in error
  for (const pattern of importPatterns) {
    const match = html.match(pattern);
    if (match && !details) {
      details = `Problematic import found: ${match[0]}`;
      break;
    }
  }

  // Build a more comprehensive error message if we found additional context
  if (details && !message.includes(details)) {
    // Keep details separate for structured error info
  }

  return { message, file, line, stack, componentStack, details };
}

/**
 * Check for runtime errors by fetching the preview page
 */
export async function checkRuntimeError(generationId: string): Promise<PreviewError | undefined> {
  const session = localSessions.get(generationId);
  if (!session || !session.url) {
    console.log(`[Preview ${generationId.slice(0,8)}] No session or URL for runtime check`);
    return undefined;
  }

  try {
    console.log(`[Preview ${generationId.slice(0,8)}] Fetching ${session.url} for error check...`);
    
    const res = await fetch(session.url, {
      headers: { 'Accept': 'text/html' },
    });
    
    console.log(`[Preview ${generationId.slice(0,8)}] Response status: ${res.status}`);
    
    // Always read the HTML body - even for 500 errors, as the body contains detailed error info
    const html = await res.text();
    console.log(`[Preview ${generationId.slice(0,8)}] HTML length: ${html.length} chars`);
    
    // Debug: Log first part of HTML and search for error indicators
    const errorIndicators = [
      'TypeError', 'ReferenceError', 'SyntaxError', 
      'is not a function', 'is not defined', 'Cannot read',
      'Runtime Error', 'Unhandled Runtime Error',
      'Error:', 'error-overlay', 'Module not found',
      'is not exported from', 'was not found in',
      'Cannot find module', 'Element type is invalid',
      'Attempted import error'
    ];
    
    const foundIndicators = errorIndicators.filter(ind => html.includes(ind));
    if (foundIndicators.length > 0) {
      console.log(`[Preview ${generationId.slice(0,8)}] Found error indicators:`, foundIndicators);
      // Log a larger sample for debugging
      console.log(`[Preview ${generationId.slice(0,8)}] HTML sample:`, html.substring(0, 3000));
    }

    // Check for Next.js error overlay (various patterns)
    // Next.js uses different class patterns depending on version
    const hasErrorOverlay = 
      html.includes('nextjs-container-errors') ||
      html.includes('nextjs__container_errors') ||
      html.includes('__next-error') ||
      html.includes('data-nextjs-dialog') ||
      html.includes('Runtime Error') ||
      html.includes('Unhandled Runtime Error') ||
      html.includes('Module not found') ||
      html.includes('Attempted import error') ||
      html.includes('is not exported from') ||
      html.includes('Element type is invalid') ||
      html.includes('Failed to compile') ||
      foundIndicators.length >= 2 || // Multiple error indicators likely means there's an error
      res.status >= 500; // 500 errors usually have error details in the body

    if (hasErrorOverlay || res.status >= 500) {
      console.log(`[Preview ${generationId.slice(0,8)}] Error detected (status: ${res.status}, hasOverlay: ${hasErrorOverlay})`);
      
      // Use the comprehensive parser to extract error details
      const parsed = parseNextJsErrorHtml(html);
      
      // Determine error type
      let errorType: 'runtime' | 'build' | 'module' = 'runtime';
      if (parsed.message.includes('Module not found') || 
          parsed.message.includes('Cannot find module') ||
          parsed.message.includes('is not exported from')) {
        errorType = 'module';
      } else if (html.includes('Failed to compile') || html.includes('Compilation failed')) {
        errorType = 'build';
      }

      // Build detailed error message for the AI
      let fullMessage = parsed.message;
      if (parsed.details) {
        fullMessage += `\n\nDetails: ${parsed.details}`;
      }
      if (parsed.componentStack) {
        fullMessage += `\n\nComponent Stack: ${parsed.componentStack}`;
      }

      const error: PreviewError = {
        type: errorType,
        message: fullMessage,
        file: parsed.file,
        line: parsed.line,
        stack: parsed.stack,
        componentStack: parsed.componentStack,
        details: parsed.details,
        timestamp: new Date(),
      };
      
      console.log(`[Preview ${generationId.slice(0,8)}] Detected error:`, {
        type: error.type,
        message: error.message.substring(0, 200),
        file: error.file,
        line: error.line,
        hasStack: !!error.stack,
        hasComponentStack: !!error.componentStack,
      });
      session.buildError = error;
      return error;
    }

    // Check for module not found in the HTML response
    if (html.includes("Module not found") || html.includes("Can't resolve")) {
      const moduleMatch = html.match(/Can't resolve '([^']+)'/);
      const fileMatch = html.match(/in '([^']+)'/);
      
      let details: string | undefined;
      if (moduleMatch) {
        const moduleName = moduleMatch[1];
        if (moduleName.startsWith('.') || moduleName.startsWith('@/')) {
          details = `The local module '${moduleName}' doesn't exist. Check the file path and ensure the file exists with the correct name.`;
        } else {
          details = `The npm package '${moduleName}' is not installed. Add it to dependencies or check if the package name is correct.`;
        }
      }
      
      const error: PreviewError = {
        type: 'module',
        message: moduleMatch ? `Module not found: Can't resolve '${moduleMatch[1]}'` : 'Module not found',
        file: fileMatch?.[1],
        details,
        timestamp: new Date(),
      };
      console.log(`[Preview ${generationId.slice(0,8)}] Module error:`, error);
      session.buildError = error;
      return error;
    }

    // Check for compilation errors in HTML
    if (html.includes('Failed to compile') || html.includes('Compilation failed')) {
      const parsed = parseNextJsErrorHtml(html);
      const error: PreviewError = {
        type: 'build',
        message: parsed.message || 'Compilation failed',
        file: parsed.file,
        line: parsed.line,
        stack: parsed.stack,
        details: parsed.details,
        timestamp: new Date(),
      };
      console.log(`[Preview ${generationId.slice(0,8)}] Build error:`, error);
      session.buildError = error;
      return error;
    }

    // No error found
    console.log(`[Preview ${generationId.slice(0,8)}] No error detected in HTML`);
    return undefined;
  } catch (e) {
    // If we can't fetch the page, return undefined (don't set error)
    console.error(`[Preview ${generationId.slice(0,8)}] Failed to check runtime error:`, e);
    return undefined;
  }
}

/**
 * Parse build output for errors
 */
function parseBuildError(output: string): PreviewError | undefined {
  // Module not found error
  const moduleMatch = output.match(/Module not found: Can't resolve '([^']+)'/);
  if (moduleMatch) {
    // Try to find the file that has this import
    const fileMatch = output.match(/in '([^']+)'/);
    return {
      type: 'module',
      message: `Module not found: Can't resolve '${moduleMatch[1]}'`,
      file: fileMatch?.[1],
      timestamp: new Date(),
    };
  }

  // Compilation failed
  if (output.includes('Failed to compile')) {
    const errorMatch = output.match(/Error:\s*(.+)/);
    return {
      type: 'build',
      message: errorMatch?.[1] || 'Compilation failed',
      timestamp: new Date(),
    };
  }

  // Build error with file/line info (e.g., "./app/page.tsx:10:5")
  const fileLineMatch = output.match(/\.\/([^\s:]+):(\d+):(\d+)/);
  if (fileLineMatch) {
    const errorMsgMatch = output.match(/Error:\s*(.+)/);
    return {
      type: 'build',
      message: errorMsgMatch?.[1] || 'Build error',
      file: fileLineMatch[1],
      line: parseInt(fileLineMatch[2]),
      timestamp: new Date(),
    };
  }

  // Type errors
  const typeErrorMatch = output.match(/Type error:\s*(.+)/);
  if (typeErrorMatch) {
    return {
      type: 'build',
      message: `Type error: ${typeErrorMatch[1]}`,
      timestamp: new Date(),
    };
  }

  // Syntax errors
  const syntaxMatch = output.match(/SyntaxError:\s*(.+)/);
  if (syntaxMatch) {
    return {
      type: 'build',
      message: `Syntax error: ${syntaxMatch[1]}`,
      timestamp: new Date(),
    };
  }

  return undefined;
}

/**
 * Setup the preview project by copying template and adding generated files
 */
async function setupProject(dir: string, generatedCode: GeneratedCode): Promise<void> {
  // Ensure base directory exists
  await mkdir(PREVIEW_BASE_DIR, { recursive: true });

  // Remove existing preview dir if it exists
  if (existsSync(dir)) {
    await rm(dir, { recursive: true, force: true });
  }

  // Copy the entire template directory
  console.log(`[Preview] Copying template from ${TEMPLATE_DIR} to ${dir}`);
  await cp(TEMPLATE_DIR, dir, { recursive: true });

  // Read the template's package.json BEFORE writing any generated files
  const packageJsonPath = join(dir, 'package.json');
  const templatePackageJson = JSON.parse(await readFileAsString(packageJsonPath));
  console.log(`[Preview] Template package.json has ${Object.keys(templatePackageJson.dependencies || {}).length} dependencies`);

  // Write generated files, but handle package.json specially
  let generatedPackageJson: Record<string, unknown> | null = null;
  
  for (const file of generatedCode.files) {
    // If the AI generated a package.json, DON'T overwrite the template's - merge it instead
    if (file.path === 'package.json' || file.path === './package.json') {
      try {
        generatedPackageJson = JSON.parse(file.content);
        console.log(`[Preview] Found generated package.json - will MERGE instead of overwrite`);
      } catch (e) {
        console.error(`[Preview] Failed to parse generated package.json:`, e);
      }
      continue; // Skip writing this file directly
    }
    
    const filePath = join(dir, file.path);
    const fileDir = dirname(filePath);
    await mkdir(fileDir, { recursive: true });
    await writeFile(filePath, file.content);
    console.log(`[Preview] Wrote generated file: ${file.path}`);
  }

  // Merge package.json: template is the base, then merge generated, then merge explicit dependencies
  const finalPackageJson = { ...templatePackageJson };
  
  // Merge dependencies from generated package.json (if any)
  if (generatedPackageJson) {
    const genDeps = generatedPackageJson.dependencies as Record<string, string> | undefined;
    const genDevDeps = generatedPackageJson.devDependencies as Record<string, string> | undefined;
    
    if (genDeps) {
      // Only add dependencies that are NOT already in the template
      // This prevents downgrading versions or losing pre-installed packages
      for (const [pkg, version] of Object.entries(genDeps)) {
        if (!finalPackageJson.dependencies[pkg]) {
          console.log(`[Preview] Adding generated dependency: ${pkg}@${version}`);
          finalPackageJson.dependencies[pkg] = version;
        } else {
          console.log(`[Preview] Keeping template dependency: ${pkg}@${finalPackageJson.dependencies[pkg]} (generated wanted: ${version})`);
        }
      }
    }
    
    if (genDevDeps) {
      for (const [pkg, version] of Object.entries(genDevDeps)) {
        if (!finalPackageJson.devDependencies?.[pkg]) {
          finalPackageJson.devDependencies = finalPackageJson.devDependencies || {};
          finalPackageJson.devDependencies[pkg] = version;
        }
      }
    }
    
    // Keep template's scripts, name, and other metadata
    console.log(`[Preview] Merged generated package.json - kept ${Object.keys(finalPackageJson.dependencies).length} dependencies`);
  }

  // Merge any additional dependencies from generatedCode.dependencies (explicit API)
  if (generatedCode.dependencies && Object.keys(generatedCode.dependencies).length > 0) {
    for (const [pkg, version] of Object.entries(generatedCode.dependencies)) {
      if (!finalPackageJson.dependencies[pkg]) {
        console.log(`[Preview] Adding explicit dependency: ${pkg}@${version}`);
        finalPackageJson.dependencies[pkg] = version;
      }
    }
  }
  
  if (generatedCode.devDependencies && Object.keys(generatedCode.devDependencies).length > 0) {
    finalPackageJson.devDependencies = finalPackageJson.devDependencies || {};
    for (const [pkg, version] of Object.entries(generatedCode.devDependencies)) {
      if (!finalPackageJson.devDependencies[pkg]) {
        finalPackageJson.devDependencies[pkg] = version;
      }
    }
  }
  
  // Write the merged package.json
  await writeFile(packageJsonPath, JSON.stringify(finalPackageJson, null, 2));
  console.log(`[Preview] Final package.json has ${Object.keys(finalPackageJson.dependencies).length} dependencies`);

  // Install dependencies
  console.log(`[Preview] Installing dependencies in ${dir}...`);
  await new Promise<void>((resolve, reject) => {
    const install = spawn('npm', ['install', '--prefer-offline', '--no-audit', '--progress=false'], {
      cwd: dir,
      stdio: 'inherit',
    });

    install.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`npm install failed with code ${code}`));
    });

    install.on('error', reject);
  });
  console.log(`[Preview] Dependencies installed`);
}

/**
 * Read a file as a string
 */
async function readFileAsString(path: string): Promise<string> {
  const { readFile } = await import('node:fs/promises');
  return readFile(path, 'utf-8');
}

/**
 * Wait for a server to be ready
 */
async function waitForServer(port: number, timeout: number): Promise<void> {
  const startTime = Date.now();

  while (Date.now() - startTime < timeout) {
    try {
      const response = await fetch(`http://localhost:${port}`, {
        signal: AbortSignal.timeout(2000),
      });
      // Server is ready when we get any response
      if (response.status < 500) {
        return;
      }
    } catch {
      // Server not ready yet
    }
    await new Promise(r => setTimeout(r, 1000));
  }

  throw new Error(`Server failed to start within ${timeout / 1000}s`);
}

/**
 * Stop all active preview sessions on THIS node
 */
export async function stopAllPreviews(): Promise<void> {
  console.log(`[Preview] Stopping all ${localSessions.size} local preview sessions...`);
  
  // Stop cleanup interval
  if (cleanupInterval) {
    clearInterval(cleanupInterval);
    cleanupInterval = null;
  }
  
  // Stop all local sessions in parallel
  const stopPromises = Array.from(localSessions.keys()).map(id => stopPreview(id));
  await Promise.allSettled(stopPromises);
  
  // Mark all sessions from this node as stopped in database
  await supabase
    .from('preview_sessions')
    .update({ status: 'stopped', stopped_at: new Date().toISOString() })
    .eq('node_id', NODE_ID)
    .in('status', ['starting', 'running']);
  
  console.log('[Preview] All local preview sessions stopped');
}

/**
 * Get preview system stats (from database - across all nodes)
 */
export async function getPreviewStats(): Promise<{
  nodeId: string;
  localSessions: number;
  totalActiveSessions: number;
  maxSessionsPerNode: number;
  maxTotalSessions: number;
  usedPorts: number[];
  sessionDetails: Array<{
    id: string;
    nodeId: string;
    port: number;
    status: string;
    ageMinutes: number;
    lastAccessMinutes: number;
  }>;
}> {
  const now = Date.now();
  
  const { data } = await supabase
    .from('preview_sessions')
    .select('*')
    .in('status', ['starting', 'running'])
    .order('started_at', { ascending: false });
  
  const sessions = (data || []) as Array<Record<string, unknown>>;
  
  return {
    nodeId: NODE_ID,
    localSessions: localSessions.size,
    totalActiveSessions: sessions.length,
    maxSessionsPerNode: CONFIG.MAX_CONCURRENT_SESSIONS_PER_NODE,
    maxTotalSessions: CONFIG.MAX_TOTAL_SESSIONS,
    usedPorts: Array.from(usedPorts),
    sessionDetails: sessions.map(s => ({
      id: String(s.generation_id).slice(0, 8),
      nodeId: String(s.node_id).slice(0, 20),
      port: Number(s.port),
      status: String(s.status),
      ageMinutes: Math.round((now - new Date(String(s.started_at)).getTime()) / 60000),
      lastAccessMinutes: Math.round((now - new Date(String(s.last_accessed_at)).getTime()) / 60000),
    })),
  };
}

// Cleanup all sessions on process exit
let isShuttingDown = false;

async function gracefulShutdown(signal: string): Promise<void> {
  if (isShuttingDown) return;
  isShuttingDown = true;
  
  console.log(`[Preview] Received ${signal}, cleaning up all preview sessions...`);
  await stopAllPreviews();
  
  // Force exit after 10 seconds if cleanup takes too long
  setTimeout(() => {
    console.log('[Preview] Force exiting...');
    process.exit(0);
  }, 10000).unref();
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('beforeExit', () => gracefulShutdown('beforeExit'));
