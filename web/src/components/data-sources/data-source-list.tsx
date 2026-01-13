'use client';

import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { dataSourcesApi, type DataSource, type KognitosAutomation } from '@/lib/api';
import { useStore } from '@/lib/store';
import {
  createAutomationSelectionKey,
  getSelectedAutomationIds,
  parseSelectionKey,
} from '@/lib/utils';
import {
  Database,
  Globe,
  GitBranch,
  MoreHorizontal,
  RefreshCw,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Eye,
  Check,
  Cpu,
  ChevronDown,
  ChevronRight,
  Workflow,
  Minus,
} from 'lucide-react';
import { toast } from 'sonner';
import { DataSourceDetailDialog } from './data-source-detail-dialog';

const typeIcons: Record<string, React.ComponentType<{ className?: string }>> = {
  postgresql: Database,
  rest: Globe,
  graphql: GitBranch,
  kognitos: Cpu,
};

const typeLabels: Record<string, string> = {
  postgresql: 'PostgreSQL',
  rest: 'REST API',
  graphql: 'GraphQL',
  kognitos: 'Kognitos',
};

const typeColors: Record<string, string> = {
  postgresql: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
  rest: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  graphql: 'bg-pink-500/10 text-pink-600 dark:text-pink-400',
  kognitos: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
};

interface DataSourceListProps {
  dataSources: DataSource[];
  isLoading?: boolean;
  selectedIds?: string[];
  onSelectionChange?: (selectedIds: string[]) => void;
  selectionMode?: boolean;
}

export function DataSourceList({ 
  dataSources, 
  isLoading, 
  selectedIds = [],
  onSelectionChange,
  selectionMode = false,
}: DataSourceListProps) {
  const { updateDataSource, removeDataSource } = useStore();
  const [refreshingIds, setRefreshingIds] = useState<Set<string>>(new Set());
  const [selectedDataSource, setSelectedDataSource] = useState<DataSource | null>(null);
  const [detailDialogOpen, setDetailDialogOpen] = useState(false);
  const [expandedKognitos, setExpandedKognitos] = useState<Set<string>>(new Set());

  const toggleSelection = (id: string) => {
    if (!onSelectionChange) return;
    const newSelection = selectedIds.includes(id)
      ? selectedIds.filter(s => s !== id)
      : [...selectedIds, id];
    onSelectionChange(newSelection);
  };

  const toggleAutomationSelection = (dataSourceId: string, automationId: string) => {
    if (!onSelectionChange) return;
    const selectionKey = createAutomationSelectionKey(dataSourceId, automationId);
    const newSelection = selectedIds.includes(selectionKey)
      ? selectedIds.filter(s => s !== selectionKey)
      : [...selectedIds, selectionKey];
    onSelectionChange(newSelection);
  };

  const toggleAllAutomations = (ds: DataSource) => {
    if (!onSelectionChange) return;
    const automations = getKognitosAutomations(ds);
    const allAutomationKeys = automations.map(a => createAutomationSelectionKey(ds.id, a.id));
    const selectedAutomations = getSelectedAutomationIds(selectedIds, ds.id);
    
    if (selectedAutomations.length === automations.length) {
      const newSelection = selectedIds.filter(s => {
        const parsed = parseSelectionKey(s);
        return parsed.dataSourceId !== ds.id;
      });
      onSelectionChange(newSelection);
    } else {
      const otherSelections = selectedIds.filter(s => {
        const parsed = parseSelectionKey(s);
        return parsed.dataSourceId !== ds.id;
      });
      onSelectionChange([...otherSelections, ...allAutomationKeys]);
    }
  };

  const toggleExpanded = (id: string) => {
    setExpandedKognitos(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleRefresh = async (ds: DataSource) => {
    setRefreshingIds((prev) => new Set(prev).add(ds.id));
    try {
      const { dataSource } = await dataSourcesApi.introspect(ds.id);
      updateDataSource(dataSource);
      toast.success('Schema refreshed successfully');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to refresh schema');
    } finally {
      setRefreshingIds((prev) => {
        const next = new Set(prev);
        next.delete(ds.id);
        return next;
      });
    }
  };

  const handleDelete = async (ds: DataSource) => {
    if (!confirm(`Delete "${ds.name}"? This action cannot be undone.`)) {
      return;
    }
    try {
      await dataSourcesApi.delete(ds.id);
      removeDataSource(ds.id);
      toast.success('Data source deleted');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to delete data source');
    }
  };

  const handleViewDetails = (ds: DataSource) => {
    setSelectedDataSource(ds);
    setDetailDialogOpen(true);
  };

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="flex items-center gap-4 p-4 rounded-xl border bg-card">
            <Skeleton className="h-10 w-10 rounded-lg" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-48" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (dataSources.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
          <Database className="h-8 w-8 text-muted-foreground" />
        </div>
        <h3 className="font-medium text-base mb-1">No data sources yet</h3>
        <p className="text-sm text-muted-foreground max-w-xs">
          Connect a database, API, or automation platform to start building data-driven UIs.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="space-y-2 w-full">
        {dataSources.map((ds) => {
          const Icon = typeIcons[ds.type];
          const hasSchema = !!ds.schema;
          const isRefreshing = refreshingIds.has(ds.id);
          const isGlobal = !ds.projectId;
          const isKognitos = ds.type === 'kognitos';
          const automations = isKognitos ? getKognitosAutomations(ds) : [];
          const isExpanded = expandedKognitos.has(ds.id);
          
          const selectedAutomations = isKognitos 
            ? getSelectedAutomationIds(selectedIds, ds.id)
            : [];
          const allAutomationsSelected = isKognitos && automations.length > 0 && selectedAutomations.length === automations.length;
          const someAutomationsSelected = isKognitos && selectedAutomations.length > 0 && selectedAutomations.length < automations.length;
          const isSelected = !isKognitos && selectedIds.includes(ds.id);

          // Kognitos with expandable automations
          if (isKognitos && selectionMode && hasSchema && automations.length > 0) {
            return (
              <div key={ds.id} className="rounded-xl border bg-card overflow-hidden w-full">
                {/* Header row */}
                <div 
                  className={`flex items-center gap-2 p-3 transition-colors ${
                    allAutomationsSelected || someAutomationsSelected ? 'bg-primary/5' : ''
                  }`}
                >
                  {/* Checkbox */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleAllAutomations(ds);
                    }}
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 transition-all ${
                      allAutomationsSelected
                        ? 'bg-primary border-primary text-primary-foreground'
                        : someAutomationsSelected
                        ? 'bg-primary/60 border-primary text-primary-foreground'
                        : 'border-muted-foreground/40 hover:border-primary/60'
                    }`}
                  >
                    {allAutomationsSelected && <Check className="h-3 w-3" />}
                    {someAutomationsSelected && <Minus className="h-3 w-3" />}
                  </button>

                  {/* Icon */}
                  <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${typeColors[ds.type]}`}>
                    <Icon className="h-5 w-5" />
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0 overflow-hidden">
                    <div className="flex items-center gap-2">
                      <span className="font-medium truncate">{ds.name}</span>
                      {isGlobal && (
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 shrink-0">
                          Global
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-xs text-muted-foreground shrink-0">
                        {automations.length} automation{automations.length !== 1 ? 's' : ''}
                      </span>
                      {selectedAutomations.length > 0 && (
                        <Badge variant="secondary" className="text-[10px] px-1.5 py-0 bg-primary/10 text-primary shrink-0">
                          {selectedAutomations.length} selected
                        </Badge>
                      )}
                    </div>
                  </div>

                  {/* Expand button */}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 w-8 p-0"
                    onClick={() => toggleExpanded(ds.id)}
                  >
                    {isExpanded ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )}
                  </Button>

                  {/* Actions */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => handleViewDetails(ds)}>
                        <Eye className="mr-2 h-4 w-4" />
                        View Details
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => handleRefresh(ds)} disabled={isRefreshing}>
                        <RefreshCw className={`mr-2 h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                        Refresh
                      </DropdownMenuItem>
                      {!selectionMode && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem className="text-destructive" onClick={() => handleDelete(ds)}>
                            <Trash2 className="mr-2 h-4 w-4" />
                            Delete
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                {/* Automation list */}
                {isExpanded && (
                  <div className="border-t bg-muted/30">
                    {automations.map((automation, index) => {
                      const automationKey = createAutomationSelectionKey(ds.id, automation.id);
                      const isAutomationSelected = selectedIds.includes(automationKey);
                      
                      return (
                        <div
                          key={automation.id}
                          className={`flex items-center gap-2 pl-6 pr-4 py-3 cursor-pointer transition-colors hover:bg-accent/50 ${
                            isAutomationSelected ? 'bg-primary/5' : ''
                          } ${index !== automations.length - 1 ? 'border-b border-border/40' : ''}`}
                          onClick={() => toggleAutomationSelection(ds.id, automation.id)}
                        >
                          {/* Checkbox */}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleAutomationSelection(ds.id, automation.id);
                            }}
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border-2 transition-all ${
                              isAutomationSelected
                                ? 'bg-primary border-primary text-primary-foreground'
                                : 'border-muted-foreground/40 hover:border-primary/60'
                            }`}
                          >
                            {isAutomationSelected && <Check className="h-2.5 w-2.5" />}
                          </button>

                          {/* Automation icon */}
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-violet-500/10">
                            <Workflow className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                          </div>

                          {/* Info - use flex-1 with min-w-0 and truncate */}
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium truncate">
                              {automation.displayName || automation.id}
                            </p>
                            {automation.description && (
                              <p className="text-xs text-muted-foreground truncate">
                                {automation.description}
                              </p>
                            )}
                          </div>

                          {/* Status */}
                          <Badge 
                            variant="outline" 
                            className={`text-[10px] px-1.5 py-0 shrink-0 ml-2 ${
                              automation.status === 'active' 
                                ? 'border-green-500/30 text-green-600 dark:text-green-400' 
                                : 'border-muted-foreground/30'
                            }`}
                          >
                            {automation.status}
                          </Badge>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          }

          // Regular data source card
          return (
            <div
              key={ds.id}
              className={`flex items-center gap-2 p-3 rounded-xl border bg-card cursor-pointer transition-all hover:bg-accent/50 w-full ${
                isSelected ? 'ring-2 ring-primary bg-primary/5' : ''
              }`}
              onClick={() => selectionMode ? (isKognitos ? toggleExpanded(ds.id) : (hasSchema && toggleSelection(ds.id))) : handleViewDetails(ds)}
            >
              {/* Checkbox - only in selection mode for non-Kognitos */}
              {selectionMode && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isKognitos) {
                      toggleExpanded(ds.id);
                    } else if (hasSchema) {
                      toggleSelection(ds.id);
                    }
                  }}
                  disabled={!hasSchema && !isKognitos}
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 transition-all ${
                    isSelected
                      ? 'bg-primary border-primary text-primary-foreground'
                      : hasSchema || isKognitos
                      ? 'border-muted-foreground/40 hover:border-primary/60'
                      : 'border-muted-foreground/20 cursor-not-allowed'
                  }`}
                >
                  {isSelected && <Check className="h-3 w-3" />}
                  {isKognitos && !isSelected && <ChevronRight className="h-3 w-3 text-muted-foreground" />}
                </button>
              )}

              {/* Icon */}
              <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${typeColors[ds.type]}`}>
                <Icon className="h-5 w-5" />
              </div>

              {/* Info */}
              <div className="flex-1 min-w-0 overflow-hidden">
                <div className="flex items-center gap-2">
                  <p className="font-medium truncate">{ds.name}</p>
                  {hasSchema ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-green-500 shrink-0" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                  )}
                  {isGlobal && (
                    <Badge variant="outline" className="text-[10px] px-1.5 py-0 shrink-0">
                      Global
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5 truncate">
                  {typeLabels[ds.type]}
                  {hasSchema && <span className="ml-1.5">{getSchemaStats(ds)}</span>}
                </p>
              </div>

              {/* Actions */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                  <Button variant="ghost" size="sm" className="h-8 w-8 p-0 shrink-0">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleViewDetails(ds); }}>
                    <Eye className="mr-2 h-4 w-4" />
                    View Details
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={(e) => { e.stopPropagation(); handleRefresh(ds); }}
                    disabled={isRefreshing}
                  >
                    <RefreshCw className={`mr-2 h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                    Refresh
                  </DropdownMenuItem>
                  {!selectionMode && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive"
                        onClick={(e) => { e.stopPropagation(); handleDelete(ds); }}
                      >
                        <Trash2 className="mr-2 h-4 w-4" />
                        Delete
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        })}
      </div>

      {/* Detail Dialog */}
      {selectedDataSource && (
        <DataSourceDetailDialog
          dataSource={selectedDataSource}
          open={detailDialogOpen}
          onOpenChange={(open) => {
            setDetailDialogOpen(open);
            if (!open) {
              setSelectedDataSource(null);
            }
          }}
        />
      )}
    </>
  );
}

function getSchemaStats(ds: DataSource): string {
  const parsed = ds.schema?.parsed as
    | { tables?: unknown[]; endpoints?: unknown[]; types?: unknown[]; kognitos?: { automations?: unknown[] } }
    | undefined;
  if (!parsed) return '';

  if (ds.type === 'postgresql' && parsed.tables) {
    return `• ${parsed.tables.length} table${(parsed.tables.length as number) !== 1 ? 's' : ''}`;
  }
  if (ds.type === 'rest' && parsed.endpoints) {
    return `• ${parsed.endpoints.length} endpoint${(parsed.endpoints.length as number) !== 1 ? 's' : ''}`;
  }
  if (ds.type === 'graphql' && parsed.types) {
    return `• ${parsed.types.length} type${(parsed.types.length as number) !== 1 ? 's' : ''}`;
  }
  if (ds.type === 'kognitos' && parsed.kognitos?.automations) {
    return `• ${parsed.kognitos.automations.length} automation${(parsed.kognitos.automations.length as number) !== 1 ? 's' : ''}`;
  }
  return '';
}

function getKognitosAutomations(ds: DataSource): KognitosAutomation[] {
  if (ds.type !== 'kognitos') return [];
  const parsed = ds.schema?.parsed as
    | { kognitos?: { automations?: KognitosAutomation[] } }
    | undefined;
  return parsed?.kognitos?.automations || [];
}
