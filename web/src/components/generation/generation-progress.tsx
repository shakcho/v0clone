'use client';

import { useState } from 'react';
import { useStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Button } from '@/components/ui/button';
import {
  CheckCircle2,
  Circle,
  Loader2,
  XCircle,
  Sparkles,
  FileCode,
  Brain,
  ChevronDown,
  ChevronUp,
  Code,
  MessageSquare,
  Terminal,
} from 'lucide-react';

export function GenerationProgress() {
  const { generationProgress } = useStore();
  // Always show debug logs by default, especially useful for debugging errors
  const [showDebugLogs, setShowDebugLogs] = useState(true);
  // Start with all logs expanded so users can see everything
  const [expandedLogs, setExpandedLogs] = useState<Set<string>>(new Set());
  
  // Auto-expand the latest log for visibility
  const latestLogId = generationProgress?.debugLogs?.[generationProgress.debugLogs.length - 1]?.id;

  if (!generationProgress) {
    return null;
  }

  const { tasks, currentThinking, filesGenerated, isComplete, error, debugLogs } = generationProgress;

  const toggleLogExpanded = (id: string) => {
    const newExpanded = new Set(expandedLogs);
    if (newExpanded.has(id)) {
      newExpanded.delete(id);
    } else {
      newExpanded.add(id);
    }
    setExpandedLogs(newExpanded);
  };

  const getLogIcon = (type: string) => {
    switch (type) {
      case 'prompt':
        return <MessageSquare className="h-3 w-3 text-blue-500" />;
      case 'response':
        return <Code className="h-3 w-3 text-green-500" />;
      default:
        return <Terminal className="h-3 w-3 text-yellow-500" />;
    }
  };

  return (
    <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-300">
      {/* Current thinking indicator */}
      {currentThinking && !isComplete && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground bg-muted/50 rounded-lg px-3 py-2 animate-in fade-in duration-200">
          <Brain className="h-4 w-4 text-primary animate-pulse" />
          <span className="truncate">{currentThinking}</span>
        </div>
      )}

      {/* Tasks list */}
      <div className="space-y-2">
        {tasks.map((task, index) => {
          const isActive = task.status === 'in_progress';
          const isCompleted = task.status === 'completed';
          const isFailed = task.status === 'failed';
          const isPending = task.status === 'pending';

          return (
            <div
              key={task.id}
              className={cn(
                'flex items-start gap-3 p-3 rounded-lg transition-all duration-300',
                'animate-in fade-in slide-in-from-left-2',
                isActive && 'bg-primary/5 border border-primary/20',
                isCompleted && 'opacity-60',
                isFailed && 'bg-destructive/5 border border-destructive/20'
              )}
              style={{ animationDelay: `${index * 100}ms` }}
            >
              {/* Status icon */}
              <div className="flex-shrink-0 mt-0.5">
                {isPending && <Circle className="h-4 w-4 text-muted-foreground" />}
                {isActive && <Loader2 className="h-4 w-4 text-primary animate-spin" />}
                {isCompleted && <CheckCircle2 className="h-4 w-4 text-green-500" />}
                {isFailed && <XCircle className="h-4 w-4 text-destructive" />}
              </div>

              {/* Task content */}
              <div className="flex-1 min-w-0">
                <p className={cn(
                  'text-sm font-medium transition-all duration-200',
                  isPending && 'text-muted-foreground',
                  isActive && 'text-foreground',
                  isCompleted && 'text-muted-foreground line-through',
                  isFailed && 'text-destructive'
                )}>
                  {task.title}
                </p>
                {(isActive || isFailed) && (
                  <p className="text-xs text-muted-foreground mt-0.5 animate-in fade-in duration-200">
                    {task.description}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Debug Logs - Collapsible */}
      {debugLogs && debugLogs.length > 0 && (
        <div className="border rounded-lg overflow-hidden">
          <button
            onClick={() => setShowDebugLogs(!showDebugLogs)}
            className="w-full flex items-center justify-between px-3 py-2 bg-muted/30 hover:bg-muted/50 transition-colors"
          >
            <span className="text-xs font-medium text-muted-foreground flex items-center gap-2">
              <Terminal className="h-3 w-3" />
              Debug Logs ({debugLogs.length})
            </span>
            {showDebugLogs ? (
              <ChevronUp className="h-4 w-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            )}
          </button>
          
          {showDebugLogs && (
            <ScrollArea className="max-h-[400px]">
              <div className="p-2 space-y-2">
                {debugLogs.map((log) => {
                  const isExpanded = expandedLogs.has(log.id);
                  const preview = log.content.slice(0, 200);
                  const hasMore = log.content.length > 200;
                  
                  return (
                    <div
                      key={log.id}
                      className="border rounded-lg overflow-hidden bg-background"
                    >
                      <button
                        onClick={() => toggleLogExpanded(log.id)}
                        className="w-full flex items-center gap-2 px-3 py-2 hover:bg-muted/30 transition-colors text-left"
                      >
                        {getLogIcon(log.type)}
                        <span className="text-xs font-medium flex-1">{log.label}</span>
                        <span className="text-[10px] text-muted-foreground">
                          {log.content.length} chars
                        </span>
                        {hasMore && (
                          isExpanded ? (
                            <ChevronUp className="h-3 w-3 text-muted-foreground" />
                          ) : (
                            <ChevronDown className="h-3 w-3 text-muted-foreground" />
                          )
                        )}
                      </button>
                      
                      <div className="px-3 pb-2">
                        <pre className="text-[10px] font-mono text-muted-foreground whitespace-pre-wrap break-all bg-muted/30 rounded p-2 overflow-x-auto">
                          {isExpanded ? log.content : preview}
                          {!isExpanded && hasMore && '...'}
                        </pre>
                        {log.metadata && (
                          <div className="mt-1 text-[10px] text-muted-foreground">
                            {Object.entries(log.metadata).map(([key, value]) => (
                              <span key={key} className="mr-2">
                                {key}: {String(value)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </ScrollArea>
          )}
        </div>
      )}

      {/* Files being generated */}
      {filesGenerated.length > 0 && (
        <div className="border-t pt-3 mt-3 animate-in fade-in duration-300">
          <p className="text-xs font-medium text-muted-foreground mb-2 flex items-center gap-1">
            <FileCode className="h-3 w-3" />
            Files generated ({filesGenerated.length})
          </p>
          <div className="space-y-1 max-h-32 overflow-y-auto">
            {filesGenerated.map((file, index) => (
              <div
                key={file}
                className="text-xs font-mono text-muted-foreground truncate flex items-center gap-1 animate-in fade-in slide-in-from-left-1 duration-200"
                style={{ animationDelay: `${index * 50}ms` }}
              >
                <CheckCircle2 className="h-3 w-3 text-green-500 flex-shrink-0" />
                {file}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Completion message */}
      {isComplete && !error && (
        <div className="flex items-center gap-2 text-sm text-green-600 bg-green-500/10 rounded-lg px-3 py-2 animate-in fade-in zoom-in-95 duration-300">
          <Sparkles className="h-4 w-4" />
          <span>Generation complete! Check the code on the right →</span>
        </div>
      )}

      {/* Error message - more prominent and scrollable for long errors */}
      {error && (
        <div className="space-y-2 p-3 border border-destructive/30 rounded-lg bg-destructive/5 animate-in fade-in zoom-in-95 duration-300">
          <div className="flex items-center gap-2 text-sm text-destructive font-medium">
            <XCircle className="h-4 w-4 flex-shrink-0" />
            <span>Error Details</span>
          </div>
          <div className="text-sm text-destructive/90 whitespace-pre-wrap break-words max-h-48 overflow-y-auto font-mono text-xs bg-destructive/10 rounded p-2">
            {error}
          </div>
        </div>
      )}
    </div>
  );
}
