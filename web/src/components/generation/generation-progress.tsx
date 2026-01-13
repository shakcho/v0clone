'use client';

import { useStore } from '@/lib/store';
import { cn, formatUserFriendlyError, isLongError } from '@/lib/utils';
import {
  CheckCircle2,
  Circle,
  Loader2,
  XCircle,
  Sparkles,
  FileCode,
  Brain,
} from 'lucide-react';

export function GenerationProgress() {
  const { generationProgress } = useStore();

  

  if (!generationProgress) {
    return null;
  }

  const { tasks, currentThinking, filesGenerated, isComplete, error } = generationProgress;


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
          <span>Generation complete!</span>
        </div>
      )}

      {/* Error message - user-friendly summary with expandable details */}
      {error && (() => {
        const hasLongError = isLongError(error);
        const friendlyError = hasLongError ? formatUserFriendlyError(error) : null;
        
        return (
          <div className="space-y-2 p-3 border border-destructive/30 rounded-lg bg-destructive/5 animate-in fade-in zoom-in-95 duration-300">
            <div className="flex items-center gap-2 text-sm text-destructive font-medium">
              <XCircle className="h-4 w-4 flex-shrink-0" />
              <span>{friendlyError?.title || 'Error'}</span>
            </div>
            
            {/* User-friendly summary */}
            {friendlyError && (
              <div className="text-sm text-destructive/90">
                <p>{friendlyError.summary}</p>
                {friendlyError.file && (
                  <p className="text-xs font-mono mt-1 text-destructive/70">
                    📁 {friendlyError.file}{friendlyError.line ? `:${friendlyError.line}` : ''}
                  </p>
                )}
              </div>
            )}
            
            {/* Full error details - collapsible for long errors */}
            {hasLongError ? (
              <details className="group">
                <summary className="text-xs text-destructive/60 cursor-pointer hover:text-destructive/80 select-none">
                  Show full error details
                </summary>
                <div className="mt-2 text-destructive/90 whitespace-pre-wrap break-words max-h-48 overflow-y-auto font-mono text-xs bg-destructive/10 rounded p-2">
                  {error}
                </div>
              </details>
            ) : (
              <div className="text-destructive/90 whitespace-pre-wrap break-words max-h-48 overflow-y-auto font-mono text-xs bg-destructive/10 rounded p-2">
                {error}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}
