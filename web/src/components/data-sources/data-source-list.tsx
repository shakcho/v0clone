'use client';

import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { dataSourcesApi, type DataSource } from '@/lib/api';
import { useStore } from '@/lib/store';
import {
  Database,
  Globe,
  GitBranch,
  MoreVertical,
  RefreshCw,
  Trash2,
  CheckCircle,
  AlertCircle,
  Settings,
  Eye,
  Check,
} from 'lucide-react';
import { toast } from 'sonner';
import { DataSourceDetailDialog } from './data-source-detail-dialog';

const typeIcons = {
  postgresql: Database,
  rest: Globe,
  graphql: GitBranch,
};

const typeLabels = {
  postgresql: 'PostgreSQL',
  rest: 'REST API',
  graphql: 'GraphQL',
};

interface DataSourceListProps {
  dataSources: DataSource[];
  isLoading?: boolean;
  /** IDs of data sources selected for use in the project */
  selectedIds?: string[];
  /** Called when selection changes */
  onSelectionChange?: (selectedIds: string[]) => void;
  /** Whether selection mode is enabled */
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

  const toggleSelection = (id: string) => {
    if (!onSelectionChange) return;
    const newSelection = selectedIds.includes(id)
      ? selectedIds.filter(s => s !== id)
      : [...selectedIds, id];
    onSelectionChange(newSelection);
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
        {[1, 2].map((i) => (
          <Card key={i}>
            <CardHeader className="pb-3">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-4 w-48" />
            </CardHeader>
          </Card>
        ))}
      </div>
    );
  }

  if (dataSources.length === 0) {
    return (
      <Card className="border-dashed">
        <CardContent className="flex flex-col items-center justify-center py-8 text-center">
          <Database className="h-10 w-10 text-muted-foreground mb-3" />
          <p className="text-sm text-muted-foreground">
            No data sources connected yet.
            <br />
            Add a data source to start generating UI.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <div className="space-y-3">
        {dataSources.map((ds) => {
          const Icon = typeIcons[ds.type];
          const hasSchema = !!ds.schema;
          const isRefreshing = refreshingIds.has(ds.id);
          const isGlobal = !ds.projectId;
          const isSelected = selectedIds.includes(ds.id);

          return (
            <Card
              key={ds.id}
              className={`cursor-pointer hover:bg-accent/50 transition-colors ${
                isSelected ? 'ring-2 ring-primary bg-primary/5' : ''
              }`}
              onClick={() => handleViewDetails(ds)}
            >
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    {/* Selection checkbox - only in selection mode */}
                    {selectionMode && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelection(ds.id);
                        }}
                        disabled={!hasSchema}
                        className={`flex h-5 w-5 items-center justify-center rounded border-2 transition-colors ${
                          isSelected
                            ? 'bg-primary border-primary text-primary-foreground'
                            : hasSchema
                            ? 'border-muted-foreground/50 hover:border-primary'
                            : 'border-muted-foreground/30 cursor-not-allowed'
                        }`}
                        title={!hasSchema ? 'Refresh schema first' : isSelected ? 'Deselect' : 'Select for project'}
                      >
                        {isSelected && <Check className="h-3 w-3" />}
                      </button>
                    )}
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div>
                      <CardTitle className="text-base flex items-center gap-2">
                        {ds.name}
                        {hasSchema ? (
                          <CheckCircle className="h-4 w-4 text-green-500" />
                        ) : (
                          <AlertCircle className="h-4 w-4 text-yellow-500" />
                        )}
                        {isGlobal && (
                          <Badge variant="outline" className="text-xs">
                            Global
                          </Badge>
                        )}
                        {isSelected && !selectionMode && (
                          <Badge variant="default" className="text-xs">
                            Selected
                          </Badge>
                        )}
                      </CardTitle>
                      <CardDescription className="text-xs">
                        {typeLabels[ds.type]}
                        {hasSchema && !!ds.schema?.parsed && (
                          <span className="ml-2">{getSchemaStats(ds)}</span>
                        )}
                        {ds.description && (
                          <span className="ml-2 text-muted-foreground">• {ds.description}</span>
                        )}
                      </CardDescription>
                    </div>
                  </div>

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                      <Button variant="ghost" size="icon" className="h-8 w-8">
                        <MoreVertical className="h-4 w-4" />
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
                        Refresh Schema
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive"
                        onClick={(e) => { e.stopPropagation(); handleDelete(ds); }}
                      >
                        <Trash2 className="mr-2 h-4 w-4" />
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </CardHeader>

              {hasSchema && (
                <CardContent className="pt-0">
                  <div className="flex flex-wrap gap-1">
                    {getSchemaItems(ds)
                      .slice(0, 5)
                      .map((item, i) => (
                        <Badge key={i} variant="secondary" className="text-xs">
                          {item}
                        </Badge>
                      ))}
                    {getSchemaItems(ds).length > 5 && (
                      <Badge variant="outline" className="text-xs">
                        +{getSchemaItems(ds).length - 5} more
                      </Badge>
                    )}
                  </div>
                </CardContent>
              )}
            </Card>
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
    | { tables?: unknown[]; endpoints?: unknown[]; types?: unknown[] }
    | undefined;
  if (!parsed) return '';

  if (ds.type === 'postgresql' && parsed.tables) {
    return `• ${parsed.tables.length} tables`;
  }
  if (ds.type === 'rest' && parsed.endpoints) {
    return `• ${parsed.endpoints.length} endpoints`;
  }
  if (ds.type === 'graphql' && parsed.types) {
    return `• ${parsed.types.length} types`;
  }
  return '';
}

function getSchemaItems(ds: DataSource): string[] {
  const parsed = ds.schema?.parsed as
    | {
        tables?: Array<{ name: string }>;
        endpoints?: Array<{ path: string; method: string }>;
        types?: Array<{ name: string }>;
      }
    | undefined;
  if (!parsed) return [];

  if (ds.type === 'postgresql' && parsed.tables) {
    return parsed.tables.map((t) => t.name);
  }
  if (ds.type === 'rest' && parsed.endpoints) {
    return parsed.endpoints.map((e) => `${e.method} ${e.path}`);
  }
  if (ds.type === 'graphql' && parsed.types) {
    return parsed.types.map((t) => t.name);
  }
  return [];
}
