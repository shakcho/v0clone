'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import type { GeneratedCode } from '@/lib/api';
import { Loader2, RefreshCw, AlertCircle, ExternalLink, Play, Square, Terminal, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useStore, type PreviewError, type PreviewSession } from '@/lib/store';
import { formatErrorForDisplay } from '@/lib/utils';

interface LivePreviewProps {
  generatedCode: GeneratedCode;
  onRequestFix?: (error: PreviewError) => void;
  autoFix?: boolean; // Enable auto-fix when error is detected
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:7333';

export function LivePreview({ generatedCode, onRequestFix, autoFix = true }: LivePreviewProps) {
  const { 
    currentGeneration, 
    setPreviewError, 
    isGenerating,
    previewSession,
    setPreviewSession,
    updatePreviewSession,
  } = useStore();
  
  // Local state for UI-only concerns (not persisted across tab switches)
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [buildError, setBuildError] = useState<PreviewError | null>(null);
  const [isAutoFixing, setIsAutoFixing] = useState(false);
  const [lastFixedError, setLastFixedError] = useState<string | null>(null);
  
  // Only check if we don't already have a running session for this generation
  const needsSessionCheck = !previewSession || 
    previewSession.generationId !== currentGeneration?.id || 
    previewSession.status !== 'running';
  const [isCheckingSession, setIsCheckingSession] = useState(needsSessionCheck);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const pollRef = useRef<NodeJS.Timeout | null>(null);
  const autoFixTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const generationId = currentGeneration?.id;
  
  // Derive stoppedReason from session
  const stoppedReason = previewSession?.status === 'stopped' ? (previewSession.stoppedReason || 'Preview was stopped') : null;

  const addLog = useCallback((msg: string) => {
    setLogs(prev => [...prev.slice(-20), `[${new Date().toLocaleTimeString()}] ${msg}`]);
  }, []);

  // Listen for error messages from the iframe (postMessage)
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      // Check if the message is from our preview iframe
      if (event.data?.type === 'preview-error' && event.data?.error) {
        const errData = event.data.error;
        const error: PreviewError = {
          type: errData.type || 'runtime',
          message: errData.message || 'Unknown error',
          file: errData.file,
          line: errData.line,
          column: errData.column,
          stack: errData.stack,
          componentStack: errData.componentStack,
          details: errData.details,
          timestamp: new Date(),
        };
        
        console.log('[LivePreview] Received error from iframe, updating state:', error);
        setBuildError(error);
        setPreviewError(error);
        addLog(`Error from preview: ${error.message}`);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [setPreviewError, addLog]);

  // Clear error when generation starts
  useEffect(() => {
    if (isGenerating) {
      setBuildError(null);
      setPreviewError(null);
      setIsAutoFixing(true); // We're now in a fixing cycle
    } else {
      // After generation completes, reset auto-fixing state after a delay
      const timer = setTimeout(() => {
        setIsAutoFixing(false);
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [isGenerating, setPreviewError]);

  // Auto-fix: Automatically trigger fix when error is detected
  useEffect(() => {
    // Skip if auto-fix is disabled, no error, no callback, or already generating
    if (!autoFix || !buildError || !onRequestFix || isGenerating || isAutoFixing) {
      return;
    }

    // Skip if this error was already fixed (prevent infinite loops)
    if (lastFixedError === buildError.message) {
      console.log('[LivePreview] Skipping auto-fix for already fixed error:', buildError.message);
      return;
    }

    // Clear any pending auto-fix timeout
    if (autoFixTimeoutRef.current) {
      clearTimeout(autoFixTimeoutRef.current);
    }

    // Debounce: Wait 1.5 seconds before triggering auto-fix
    // This prevents rapid-fire fixes and allows time to see the error
    autoFixTimeoutRef.current = setTimeout(() => {
      console.log('[LivePreview] Auto-triggering fix for error:', buildError.message);
      addLog(`🔧 Auto-fixing: ${buildError.message}`);
      
      setLastFixedError(buildError.message);
      setIsAutoFixing(true);
      onRequestFix(buildError);
    }, 1500);

    return () => {
      if (autoFixTimeoutRef.current) {
        clearTimeout(autoFixTimeoutRef.current);
      }
    };
  }, [buildError, onRequestFix, autoFix, isGenerating, isAutoFixing, lastFixedError, addLog]);

  // Reset last fixed error when generation ID changes (new generation)
  useEffect(() => {
    setLastFixedError(null);
  }, [generationId]);

  const handleFixError = useCallback(() => {
    if (buildError && onRequestFix) {
      setLastFixedError(buildError.message);
      setIsAutoFixing(true);
      onRequestFix(buildError);
    }
  }, [buildError, onRequestFix]);

  // Check for existing session on mount - but only if we don't have a session in store
  useEffect(() => {
    if (!generationId) {
      setIsCheckingSession(false);
      return;
    }

    // If we already have a running session for this generation, no need to check
    if (previewSession?.generationId === generationId && previewSession?.status === 'running') {
      setIsCheckingSession(false);
      addLog('Using existing preview session');
      return;
    }

    const checkStatus = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/preview/status/${generationId}`);
        if (res.ok) {
          const data = await res.json();
          if (data.session?.status === 'running') {
            setPreviewSession(data.session);
            addLog('Found existing preview session');
          } else if (data.session?.status === 'stopped') {
            // Session was stopped (e.g., server restart) - user can restart
            setPreviewSession({
              ...data.session,
              stoppedReason: data.session.stoppedReason || 'Preview was stopped',
            });
            addLog(`Previous session stopped: ${data.session.stoppedReason || 'Preview was stopped'}`);
          } else {
            // No session found
            setPreviewSession(null);
          }
        } else {
          setPreviewSession(null);
        }
      } catch {
        // Ignore - session doesn't exist
        setPreviewSession(null);
      } finally {
        setIsCheckingSession(false);
      }
    };

    checkStatus();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generationId]); // Only run when generationId changes

  // Poll for session status when starting
  useEffect(() => {
    if (!isStarting || !generationId) return;

    const poll = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/preview/status/${generationId}`);
        if (res.ok) {
          const data = await res.json();
          if (data.session?.status === 'running') {
            setPreviewSession(data.session);
            setIsStarting(false);
            addLog(`Server ready at ${data.session.url}`);
            if (pollRef.current) {
              clearInterval(pollRef.current);
              pollRef.current = null;
            }
          }
          
          // Check for errors from the backend
          if (data.error && !buildError) {
            console.log('[LivePreview] Error detected from status poll:', data.error);
            const detectedError: PreviewError = {
              type: data.error.type || 'build',
              message: data.error.message || 'Unknown error',
              file: data.error.file,
              line: data.error.line,
              stack: data.error.stack,
              componentStack: data.error.componentStack,
              details: data.error.details,
              timestamp: new Date(data.error.timestamp || Date.now()),
            };
            setBuildError(detectedError);
            setPreviewError(detectedError);
            addLog(`Error detected: ${detectedError.message}`);
          }
        }
      } catch {
        // Ignore polling errors
      }
    };

    pollRef.current = setInterval(poll, 2000);
    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [isStarting, generationId, addLog, setPreviewSession, buildError, setPreviewError]);

  // Poll for errors while session is running (check every 3 seconds)
  const errorPollRef = useRef<NodeJS.Timeout | null>(null);
  
  useEffect(() => {
    // Only poll when session is running and we don't already have an error or are fixing
    const isSessionRunning = previewSession?.generationId === generationId && previewSession?.status === 'running';
    
    if (!isSessionRunning || !generationId || buildError || isGenerating || isAutoFixing) {
      if (errorPollRef.current) {
        clearInterval(errorPollRef.current);
        errorPollRef.current = null;
      }
      return;
    }

    const checkForErrors = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/preview/status/${generationId}`);
        if (res.ok) {
          const data = await res.json();
          
          // Check for errors from the backend
          if (data.error) {
            console.log('[LivePreview] Error detected from running session:', data.error);
            const detectedError: PreviewError = {
              type: data.error.type || 'build',
              message: data.error.message || 'Unknown error',
              file: data.error.file,
              line: data.error.line,
              stack: data.error.stack,
              componentStack: data.error.componentStack,
              details: data.error.details,
              timestamp: new Date(data.error.timestamp || Date.now()),
            };
            setBuildError(detectedError);
            setPreviewError(detectedError);
            addLog(`Error detected: ${detectedError.message}`);
            
            // Stop polling once we've found an error
            if (errorPollRef.current) {
              clearInterval(errorPollRef.current);
              errorPollRef.current = null;
            }
          }
        }
      } catch {
        // Ignore polling errors
      }
    };

    // Initial check after a short delay (let the page load first)
    const initialCheckTimeout = setTimeout(checkForErrors, 2000);
    
    // Then poll every 3 seconds
    errorPollRef.current = setInterval(checkForErrors, 3000);
    
    return () => {
      clearTimeout(initialCheckTimeout);
      if (errorPollRef.current) {
        clearInterval(errorPollRef.current);
        errorPollRef.current = null;
      }
    };
  }, [previewSession, generationId, buildError, isGenerating, isAutoFixing, setPreviewError, addLog]);

  const startPreview = useCallback(async () => {
    if (!generationId) return;

    setIsStarting(true);
    setError(null);
    setPreviewSession(null);  // Clear any stopped session
    setLogs([]);
    addLog('Starting preview server...');

    try {
      const res = await fetch(`${API_BASE}/api/preview/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ generationId }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to start preview');
      }

      addLog('Installing dependencies...');
      
      if (data.session.status === 'running') {
        setPreviewSession(data.session);
        setIsStarting(false);
        addLog(`Server ready at ${data.session.url}`);
      } else {
        addLog('Waiting for server to start...');
        // Polling will handle the rest
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to start preview';
      setError(msg);
      setIsStarting(false);
      addLog(`Error: ${msg}`);
    }
  }, [generationId, addLog, setPreviewSession]);

  const stopPreview = useCallback(async () => {
    if (!generationId) return;

    try {
      await fetch(`${API_BASE}/api/preview/stop`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ generationId }),
      });

      setPreviewSession(null);
      addLog('Preview stopped');
    } catch (e) {
      console.error('Failed to stop preview:', e);
    }
  }, [generationId, addLog, setPreviewSession]);

  const refreshPreview = () => {
    if (iframeRef.current) {
      iframeRef.current.src = iframeRef.current.src;
    }
  };

  if (generatedCode.files.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-muted-foreground">
        <div className="text-center">
          <AlertCircle className="h-12 w-12 mx-auto mb-4 opacity-50" />
          <p>No files to preview</p>
        </div>
      </div>
    );
  }

  // Checking for existing session - show loading state briefly
  if (isCheckingSession) {
    return (
      <div className="h-full flex items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // Check if session is for current generation and running
  const isSessionRunning = previewSession?.generationId === generationId && previewSession?.status === 'running';
  const isSessionStopped = previewSession?.generationId === generationId && previewSession?.status === 'stopped';

  // Not started - show start button
  if (!isSessionRunning && !isStarting) {
    return (
      <div className="h-full flex flex-col bg-muted/30">
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center space-y-4 max-w-md mx-auto px-4">
            {stoppedReason ? (
              // Session was stopped - show restart option
              <>
                <div className="w-16 h-16 mx-auto rounded-full bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center">
                  <RefreshCw className="h-8 w-8 text-amber-600 dark:text-amber-400" />
                </div>
                <h3 className="font-semibold text-lg">Preview Stopped</h3>
                <p className="text-sm text-muted-foreground">
                  {stoppedReason}
                </p>
                <Button 
                  onClick={startPreview}
                  size="lg" 
                  className="gap-2"
                >
                  <RefreshCw className="h-4 w-4" />
                  Restart Preview
                </Button>
              </>
            ) : (
              // Normal start state
              <>
                <div className="w-16 h-16 mx-auto rounded-full bg-primary/10 flex items-center justify-center">
                  <Play className="h-8 w-8 text-primary" />
                </div>
                <h3 className="font-semibold text-lg">Live Preview</h3>
                <p className="text-sm text-muted-foreground">
                  Start a real Next.js development server to preview your generated UI.
                </p>
              </>
            )}
            {error && (
              <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-lg text-sm text-destructive">
                {error}
              </div>
            )}
            {!stoppedReason && (
              <Button onClick={startPreview} size="lg" className="gap-2">
                <Play className="h-4 w-4" />
                Start Preview
              </Button>
            )}
            <p className="text-xs text-muted-foreground">
              This will start a Next.js server on the backend.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Starting
  if (isStarting) {
    return (
      <div className="h-full flex flex-col bg-muted/30">
        <div className="flex-1 flex flex-col items-center justify-center gap-4 p-4">
          <Loader2 className="h-10 w-10 animate-spin text-primary" />
          <div className="text-center">
            <h3 className="font-semibold">Starting Preview...</h3>
            <p className="text-sm text-muted-foreground mt-1">
              Installing dependencies and starting Next.js server
            </p>
          </div>
        </div>
        
        {/* Terminal logs */}
        <div className="border-t bg-zinc-900 text-green-400 font-mono text-xs">
          <div className="flex items-center gap-2 px-3 py-1.5 border-b border-zinc-700">
            <Terminal className="h-3 w-3" />
            <span className="text-zinc-400">Terminal</span>
          </div>
          <ScrollArea className="h-24">
            <div className="p-2 space-y-0.5">
              {logs.map((log, i) => (
                <div key={i} className="text-green-300">{log}</div>
              ))}
            </div>
          </ScrollArea>
        </div>
      </div>
    );
  }

  // Running - show iframe
  return (
    <div className="h-full flex flex-col bg-white">
      {/* Toolbar */}
      <div className="flex-shrink-0 flex items-center justify-between px-3 py-2 border-b bg-muted/50 gap-2">
        <div className="flex items-center gap-2">
          <div className={`w-2 h-2 rounded-full ${buildError ? 'bg-red-500' : 'bg-green-500'} animate-pulse`} />
          <span className="text-xs font-mono text-muted-foreground truncate max-w-[250px]">
            {previewSession?.url || `localhost:${previewSession?.port}`}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={refreshPreview}
            className="h-7 w-7 p-0"
            title="Refresh page"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              await stopPreview();
              startPreview();
            }}
            className="h-7 px-2 gap-1 text-xs"
            title="Restart server"
          >
            <Play className="h-3 w-3" />
            Restart
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => previewSession?.url && window.open(previewSession.url, '_blank')}
            className="h-7 w-7 p-0"
            title="Open in new tab"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={stopPreview}
            className="h-7 w-7 p-0 text-destructive hover:text-destructive"
            title="Stop server"
          >
            <Square className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Error banner - shows auto-fixing status */}
      {buildError && (() => {
        // Always format error for clean, user-friendly display
        const errorInfo = formatErrorForDisplay(buildError.message);
        
        const displayTitle = isGenerating || isAutoFixing 
          ? '🔧 Auto-fixing...' 
          : errorInfo.title;
        
        const displayMessage = errorInfo.summary;
        const displayFile = errorInfo.file || buildError.file;
        const displayLine = errorInfo.line || buildError.line;
        
        return (
          <div className={`flex-shrink-0 border-b px-3 py-2 ${
            isGenerating || isAutoFixing 
              ? 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800' 
              : 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800'
          }`}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2 flex-1 min-w-0">
                {isGenerating || isAutoFixing ? (
                  <Loader2 className="h-4 w-4 text-amber-500 mt-0.5 flex-shrink-0 animate-spin" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-red-500 mt-0.5 flex-shrink-0" />
                )}
                <div className="text-sm min-w-0">
                  <p className={`font-medium ${
                    isGenerating || isAutoFixing 
                      ? 'text-amber-700 dark:text-amber-400' 
                      : 'text-red-700 dark:text-red-400'
                  }`}>
                    {displayTitle}
                  </p>
                  <p className={`text-xs mt-0.5 ${
                    isGenerating || isAutoFixing 
                      ? 'text-amber-600 dark:text-amber-300' 
                      : 'text-red-600 dark:text-red-300'
                  }`} title={buildError.message}>
                    {displayMessage}
                  </p>
                  {displayFile && (
                    <p className={`text-xs mt-0.5 font-mono ${
                      isGenerating || isAutoFixing 
                        ? 'text-amber-500 dark:text-amber-400' 
                        : 'text-red-500 dark:text-red-400'
                    }`}>
                      {displayFile}{displayLine ? `:${displayLine}` : ''}
                    </p>
                  )}
                </div>
              </div>
              {/* Manual fix button - fallback if auto-fix doesn't work */}
              {!autoFix && !isGenerating && (
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={handleFixError}
                  className="gap-1.5 flex-shrink-0"
                >
                  <Wrench className="h-3.5 w-3.5" />
                  Fix Error
                </Button>
              )}
            </div>
          </div>
        );
      })()}

      {/* Preview iframe */}
      <div className="flex-1 relative min-h-0">
        {previewSession?.url && (
          <iframe
            ref={iframeRef}
            src={previewSession.url}
            className="w-full h-full border-0"
            title="Next.js Preview"
          />
        )}
      </div>
    </div>
  );
}
