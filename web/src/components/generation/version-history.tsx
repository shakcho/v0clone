'use client';

import { formatDistanceToNow } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { generationsApi, type Generation } from '@/lib/api';
import { useStore } from '@/lib/store';
import { History, RotateCcw, CheckCircle, Clock, XCircle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useState } from 'react';

interface VersionHistoryProps {
  generations: Generation[];
  isLoading?: boolean;
}

const statusIcons = {
  pending: Clock,
  generating: Loader2,
  completed: CheckCircle,
  failed: XCircle,
};

const statusColors = {
  pending: 'text-yellow-500',
  generating: 'text-blue-500 animate-spin',
  completed: 'text-green-500',
  failed: 'text-red-500',
};

export function VersionHistory({ generations, isLoading }: VersionHistoryProps) {
  const { currentGeneration, setCurrentGeneration, addGeneration } = useStore();
  const [rollingBack, setRollingBack] = useState<string | null>(null);

  const handleRollback = async (gen: Generation) => {
    if (gen.status !== 'completed') {
      toast.error('Can only rollback to completed versions');
      return;
    }

    setRollingBack(gen.id);
    try {
      const { generation } = await generationsApi.rollback(gen.id);
      addGeneration(generation);
      setCurrentGeneration(generation);
      toast.success(`Rolled back to version ${gen.version}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to rollback');
    } finally {
      setRollingBack(null);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-2">
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-16 w-full" />
        ))}
      </div>
    );
  }

  if (generations.length === 0) {
    return (
      <div className="text-center py-8 text-sm text-muted-foreground">
        <History className="h-8 w-8 mx-auto mb-2 opacity-50" />
        No versions yet.
        <br />
        Generate code to create the first version.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {generations.map((gen) => {
        const StatusIcon = statusIcons[gen.status];
        const isSelected = currentGeneration?.id === gen.id;
        const isRollingBack = rollingBack === gen.id;

        return (
          <div
            key={gen.id}
            className={`group flex items-start gap-3 p-3 rounded-lg cursor-pointer transition-colors border ${
              isSelected
                ? 'bg-accent border-accent'
                : 'hover:bg-muted/50 border-transparent'
            }`}
            onClick={() => gen.status === 'completed' && setCurrentGeneration(gen)}
          >
            <StatusIcon className={`h-4 w-4 mt-0.5 flex-shrink-0 ${statusColors[gen.status]}`} />
            
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-medium text-sm">v{gen.version}</span>
                <Badge
                  variant={gen.status === 'completed' ? 'default' : 'secondary'}
                  className="text-xs"
                >
                  {gen.status}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground line-clamp-2 mt-1">
                {gen.prompt}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                {formatDistanceToNow(new Date(gen.createdAt), { addSuffix: true })}
              </p>
            </div>

            {gen.status === 'completed' && !isSelected && (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 opacity-0 group-hover:opacity-100 flex-shrink-0"
                onClick={(e) => {
                  e.stopPropagation();
                  handleRollback(gen);
                }}
                disabled={isRollingBack}
              >
                {isRollingBack ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RotateCcw className="h-4 w-4" />
                )}
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}
