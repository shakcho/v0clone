'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { DataSourceList } from '@/components/data-sources/data-source-list';
import { AddDataSourceDialog } from '@/components/data-sources/add-data-source-dialog';
import { dataSourcesApi, type DataSource } from '@/lib/api';
import { useStore } from '@/lib/store';
import { Database, Plus } from 'lucide-react';
import { toast } from 'sonner';

export default function DataSourcesPage() {
  const { dataSources, setDataSources } = useStore();
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    loadDataSources();
  }, []);

  const loadDataSources = async () => {
    try {
      // Load all data sources (global ones)
      const { dataSources: sources } = await dataSourcesApi.list(undefined, true);
      setDataSources(sources);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to load data sources');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="container py-8">
      <div className="max-w-5xl mx-auto">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Data Sources</h1>
            <p className="text-muted-foreground text-sm mt-1">
              Manage your APIs and databases. Link them to projects for AI-generated UI.
            </p>
          </div>
          <AddDataSourceDialog />
        </div>

        {/* Content */}
        {isLoading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="rounded-lg border border-border bg-card p-5">
                <div className="flex items-start gap-3">
                  <Skeleton className="h-9 w-9 rounded-lg" />
                  <div className="space-y-2 flex-1">
                    <Skeleton className="h-5 w-32" />
                    <Skeleton className="h-4 w-48" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : dataSources.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-muted mb-5">
              <Database className="h-8 w-8 text-muted-foreground" />
            </div>
            <h2 className="text-xl font-medium mb-2">No data sources yet</h2>
            <p className="text-muted-foreground mb-6 max-w-sm text-sm">
              Add your first data source to start generating UI components from your APIs and databases.
            </p>
            <AddDataSourceDialog />
          </div>
        ) : (
          <DataSourceList dataSources={dataSources} />
        )}
      </div>
    </div>
  );
}

