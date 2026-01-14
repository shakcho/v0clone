'use client';

import { useState, useEffect, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import {
  dataSourcesApi,
  type DataSource,
  type RestConfig,
  type GraphQLConfig,
  type PostgreSQLConfig,
  type KognitosAutomation,
  type UpdateDataSourceData,
} from '@/lib/api';
import { useStore } from '@/lib/store';
import {
  Bot,
  Database,
  Globe,
  GitBranch,
  Loader2,
  RefreshCw,
  Save,
  ExternalLink,
  Copy,
  Check,
  AlertTriangle,
} from 'lucide-react';
import { toast } from 'sonner';

interface DataSourceDetailDialogProps {
  dataSource: DataSource;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const typeIcons: Record<string, React.ComponentType<{ className?: string }>> = {
  postgresql: Database,
  rest: Globe,
  graphql: GitBranch,
  kognitos: Bot,
};

const typeLabels: Record<string, string> = {
  postgresql: 'PostgreSQL',
  rest: 'REST API',
  graphql: 'GraphQL',
  kognitos: 'Kognitos',
};

export function DataSourceDetailDialog({
  dataSource,
  open,
  onOpenChange,
}: DataSourceDetailDialogProps) {
  const { updateDataSource } = useStore();
  const [activeTab, setActiveTab] = useState<'details' | 'schema' | 'config'>('details');
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [copied, setCopied] = useState(false);

  // Editable fields
  const [name, setName] = useState(dataSource.name);
  const [description, setDescription] = useState(dataSource.description || '');
  
  // Config fields based on type
  const [restUrl, setRestUrl] = useState('');
  const [restBaseUrl, setRestBaseUrl] = useState('');
  const [graphqlEndpoint, setGraphqlEndpoint] = useState('');
  
  // Authorization fields (for REST and GraphQL)
  const [authHeader, setAuthHeader] = useState('');
  const [authValue, setAuthValue] = useState('');
  
  const Icon = typeIcons[dataSource.type];

  // Get automations from schema for Kognitos (memoized to prevent infinite loops)
  // Note: API returns display_name (snake_case), we normalize to displayName
  const kognitosAutomations = useMemo(() => {
    if (dataSource.type !== 'kognitos') return [];
    
    const rawAutomations = (dataSource.schema?.parsed as { 
      kognitos?: { automations?: Array<KognitosAutomation & { display_name?: string }> } 
    })?.kognitos?.automations || [];
    
    // Normalize display_name to displayName for consistent access
    return rawAutomations.map(a => ({
      ...a,
      displayName: a.displayName || a.display_name || a.id || 'Untitled Automation',
    }));
  }, [dataSource.type, dataSource.schema?.parsed]);

  // Initialize config fields when dataSource changes
  useEffect(() => {
    setName(dataSource.name);
    setDescription(dataSource.description || '');
    
    if (dataSource.type === 'rest') {
      const config = dataSource.config as RestConfig;
      setRestUrl(config.specUrl || config.docsUrl || '');
      // Get baseUrl from config, or fall back to parsed schema baseUrl
      const parsedBaseUrl = (dataSource.schema?.parsed as { baseUrl?: string })?.baseUrl;
      setRestBaseUrl(config.baseUrl || parsedBaseUrl || '');
      // Extract auth header from headers object
      const headers = config.headers || {};
      const headerEntries = Object.entries(headers);
      if (headerEntries.length > 0) {
        setAuthHeader(headerEntries[0][0]);
        setAuthValue(headerEntries[0][1]);
      } else {
        setAuthHeader('');
        setAuthValue('');
      }
    } else if (dataSource.type === 'graphql') {
      const config = dataSource.config as GraphQLConfig;
      setGraphqlEndpoint(config.endpoint || '');
      // Extract auth header from headers object
      const headers = config.headers || {};
      const headerEntries = Object.entries(headers);
      if (headerEntries.length > 0) {
        setAuthHeader(headerEntries[0][0]);
        setAuthValue(headerEntries[0][1]);
      } else {
        setAuthHeader('');
        setAuthValue('');
      }
    } else if (dataSource.type === 'kognitos') {
      setAuthHeader('');
      setAuthValue('');
    } else {
      setAuthHeader('');
      setAuthValue('');
    }
  }, [dataSource]);

  const handleSave = async () => {
    if (!name.trim()) {
      toast.error('Name is required');
      return;
    }

    setIsSaving(true);
    try {
      const updateData: UpdateDataSourceData = {
        name: name.trim(),
        description: description.trim() || undefined,
      };

      // Update config if changed
      if (dataSource.type === 'rest') {
        const currentConfig = dataSource.config as RestConfig;
        // Build headers object from auth fields
        const headers: Record<string, string> = {};
        if (authHeader && authValue) {
          headers[authHeader] = authValue;
        }
        const newConfig: RestConfig = {
          ...currentConfig,
          specUrl: restUrl || undefined,
          baseUrl: restBaseUrl || undefined,
          headers: Object.keys(headers).length > 0 ? headers : undefined,
        };
        updateData.config = newConfig;
      } else if (dataSource.type === 'graphql') {
        const currentConfig = dataSource.config as GraphQLConfig;
        // Build headers object from auth fields
        const headers: Record<string, string> = {};
        if (authHeader && authValue) {
          headers[authHeader] = authValue;
        }
        const newConfig: GraphQLConfig = {
          ...currentConfig,
          endpoint: graphqlEndpoint || undefined,
          headers: Object.keys(headers).length > 0 ? headers : undefined,
        };
        updateData.config = newConfig;
      }

      const { dataSource: updated } = await dataSourcesApi.update(dataSource.id, updateData);
      updateDataSource(updated);
      toast.success('Data source updated');
      setIsEditing(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to update');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      const { dataSource: refreshed } = await dataSourcesApi.introspect(dataSource.id);
      updateDataSource(refreshed);
      toast.success('Schema refreshed');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to refresh');
    } finally {
      setIsRefreshing(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    toast.success('Copied to clipboard');
  };

  const getBaseUrl = (): string => {
    if (dataSource.type === 'rest') {
      const config = dataSource.config as RestConfig;
      return config.baseUrl || config.specUrl || config.docsUrl || '';
    }
    if (dataSource.type === 'graphql') {
      const config = dataSource.config as GraphQLConfig;
      return config.endpoint || '';
    }
    return '';
  };

  const getSchemaPreview = (): string => {
    if (!dataSource.schema?.raw) return 'No schema available';
    
    try {
      // Try to pretty-print JSON
      const parsed = JSON.parse(dataSource.schema.raw);
      return JSON.stringify(parsed, null, 2);
    } catch {
      // Return raw if not JSON
      return dataSource.schema.raw;
    }
  };

  const hasSchema = !!dataSource.schema;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh]">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted">
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="flex items-center gap-2">
                {isEditing ? (
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="h-8 w-64"
                    placeholder="Data source name"
                  />
                ) : (
                  dataSource.name
                )}
                <Badge variant="secondary">{typeLabels[dataSource.type]}</Badge>
              </DialogTitle>
              <DialogDescription>
                {isEditing ? (
                  <Input
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="h-7 mt-1 text-xs"
                    placeholder="Add a description..."
                  />
                ) : (
                  dataSource.description || 'No description'
                )}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as typeof activeTab)}>
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="details">Details</TabsTrigger>
            <TabsTrigger value="config">Configuration</TabsTrigger>
            <TabsTrigger value="schema">Schema</TabsTrigger>
          </TabsList>

          <TabsContent value="details" className="mt-4 space-y-4">
            <div className="grid gap-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs text-muted-foreground">Type</Label>
                  <p className="text-sm font-medium">{typeLabels[dataSource.type]}</p>
                </div>
                <div>
                  <Label className="text-xs text-muted-foreground">Status</Label>
                  <div className="flex items-center gap-2">
                    {hasSchema ? (
                      <>
                        <div className="h-2 w-2 rounded-full bg-green-500" />
                        <span className="text-sm text-green-600">Schema loaded</span>
                      </>
                    ) : (
                      <>
                        <div className="h-2 w-2 rounded-full bg-yellow-500" />
                        <span className="text-sm text-yellow-600">No schema</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {getBaseUrl() && (
                <div>
                  <Label className="text-xs text-muted-foreground">
                    {dataSource.type === 'graphql' ? 'Endpoint' : 'URL'}
                  </Label>
                  <div className="flex items-center gap-2 mt-1">
                    <code className="flex-1 px-2 py-1 text-xs bg-muted rounded font-mono truncate">
                      {getBaseUrl()}
                    </code>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() => copyToClipboard(getBaseUrl())}
                    >
                      {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() => window.open(getBaseUrl(), '_blank')}
                    >
                      <ExternalLink className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              )}

              {hasSchema && (
                <div>
                  <Label className="text-xs text-muted-foreground">Schema Statistics</Label>
                  <div className="flex gap-2 mt-1">
                    {dataSource.type === 'rest' && (
                      <Badge variant="outline">
                        {(dataSource.schema?.parsed as { endpoints?: unknown[] })?.endpoints?.length || 0} endpoints
                      </Badge>
                    )}
                    {dataSource.type === 'graphql' && (
                      <Badge variant="outline">
                        {(dataSource.schema?.parsed as { types?: unknown[] })?.types?.length || 0} types
                      </Badge>
                    )}
                    {dataSource.type === 'postgresql' && (
                      <Badge variant="outline">
                        {(dataSource.schema?.parsed as { tables?: unknown[] })?.tables?.length || 0} tables
                      </Badge>
                    )}
                    {dataSource.type === 'kognitos' && (
                      <Badge variant="outline">
                        {(dataSource.schema?.parsed as { kognitos?: { automations?: unknown[] } })?.kognitos?.automations?.length || 0} automations
                      </Badge>
                    )}
                  </div>
                </div>
              )}

              {/* Endpoints/Tables/Types/Automations List */}
              {hasSchema && (
                <div>
                  <Label className="text-xs text-muted-foreground">
                    {dataSource.type === 'rest' ? 'Endpoints' : 
                     dataSource.type === 'postgresql' ? 'Tables' : 
                     dataSource.type === 'kognitos' ? 'Automations' : 'Types'}
                  </Label>
                  <ScrollArea className="h-[200px] mt-2 rounded-lg border">
                    <div className="p-2 space-y-1">
                      {dataSource.type === 'rest' && (() => {
                        const endpoints = (dataSource.schema?.parsed as { endpoints?: Array<{ path: string; method: string; summary?: string }> })?.endpoints || [];
                        return endpoints.map((ep, i) => (
                          <div key={i} className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted/50">
                            <Badge 
                              variant="outline" 
                              className={`text-xs font-mono min-w-[50px] justify-center ${
                                ep.method === 'GET' ? 'text-green-600 border-green-300' :
                                ep.method === 'POST' ? 'text-blue-600 border-blue-300' :
                                ep.method === 'PUT' ? 'text-orange-600 border-orange-300' :
                                ep.method === 'PATCH' ? 'text-yellow-600 border-yellow-300' :
                                ep.method === 'DELETE' ? 'text-red-600 border-red-300' :
                                'text-gray-600 border-gray-300'
                              }`}
                            >
                              {ep.method}
                            </Badge>
                            <code className="text-xs font-mono flex-1 truncate">{ep.path}</code>
                            {ep.summary && (
                              <span className="text-xs text-muted-foreground truncate max-w-[150px]" title={ep.summary}>
                                {ep.summary}
                              </span>
                            )}
                          </div>
                        ));
                      })()}
                      {dataSource.type === 'postgresql' && (() => {
                        type ColumnInfo = { 
                          name: string; 
                          type: string; 
                          nullable: boolean; 
                          isPrimaryKey: boolean; 
                          isForeignKey: boolean;
                        };
                        type ForeignKeyInfo = {
                          column: string;
                          referencedTable: string;
                          referencedColumn: string;
                        };
                        type TableInfo = { 
                          name: string; 
                          schema: string;
                          columns: ColumnInfo[];
                          primaryKey?: string[];
                          foreignKeys?: ForeignKeyInfo[];
                        };
                        const tables = (dataSource.schema?.parsed as { tables?: TableInfo[] })?.tables || [];
                        return tables.map((table, i) => (
                          <div key={i} className="border rounded-lg overflow-hidden mb-2">
                            <div className="flex items-center gap-2 px-3 py-2 bg-muted/50">
                              <Database className="h-3.5 w-3.5 text-muted-foreground" />
                              <code className="text-sm font-medium font-mono">
                                {table.schema !== 'public' && (
                                  <span className="text-muted-foreground">{table.schema}.</span>
                                )}
                                {table.name}
                              </code>
                              <Badge variant="outline" className="text-xs ml-auto">
                                {table.columns.length} columns
                              </Badge>
                            </div>
                            <div className="px-3 py-2 space-y-1">
                              {table.columns.map((col, j) => (
                                <div key={j} className="flex items-center gap-2 text-xs">
                                  <span className="font-mono font-medium w-32 truncate" title={col.name}>
                                    {col.name}
                                  </span>
                                  <span className="text-muted-foreground font-mono flex-1 truncate" title={col.type}>
                                    {col.type}
                                  </span>
                                  <div className="flex gap-1">
                                    {col.isPrimaryKey && (
                                      <Badge variant="default" className="text-[10px] px-1 py-0 h-4">PK</Badge>
                                    )}
                                    {col.isForeignKey && (
                                      <Badge variant="secondary" className="text-[10px] px-1 py-0 h-4">FK</Badge>
                                    )}
                                    {col.nullable && (
                                      <span className="text-muted-foreground/60 text-[10px]">null</span>
                                    )}
                                  </div>
                                </div>
                              ))}
                              {table.foreignKeys && table.foreignKeys.length > 0 && (
                                <div className="pt-2 mt-2 border-t text-xs text-muted-foreground">
                                  <span className="font-medium">Foreign Keys: </span>
                                  {table.foreignKeys.map((fk, k) => (
                                    <span key={k} className="font-mono">
                                      {fk.column} → {fk.referencedTable}.{fk.referencedColumn}
                                      {k < (table.foreignKeys?.length ?? 0) - 1 && ', '}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        ));
                      })()}
                      {dataSource.type === 'graphql' && (() => {
                        const types = (dataSource.schema?.parsed as { types?: Array<{ name: string; type?: string }> })?.types || [];
                        return types.map((type, i) => (
                          <div key={i} className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted/50">
                            <GitBranch className="h-3 w-3 text-muted-foreground" />
                            <code className="text-xs font-mono">{type.name}</code>
                            {type.type && (
                              <Badge variant="secondary" className="text-xs">{type.type}</Badge>
                            )}
                          </div>
                        ));
                      })()}
                      {dataSource.type === 'kognitos' && (() => {
                        return kognitosAutomations.map((automation) => (
                          <div 
                            key={automation.id} 
                            className="flex items-start gap-2 px-2 py-2 rounded hover:bg-muted/50"
                          >
                            <Bot className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-medium">
                                  {automation.displayName || 'Untitled Automation'}
                                </span>
                                {automation.status && (
                                  <Badge 
                                    variant="outline" 
                                    className={`text-xs shrink-0 ${
                                      automation.status === 'active' ? 'text-green-600 border-green-300' :
                                      automation.status === 'draft' ? 'text-yellow-600 border-yellow-300' :
                                      'text-gray-600 border-gray-300'
                                    }`}
                                  >
                                    {automation.status}
                                  </Badge>
                                )}
                              </div>
                              {automation.description && (
                                <p className="text-xs text-muted-foreground mt-0.5">
                                  {automation.description}
                                </p>
                              )}
                              <p className="text-xs text-muted-foreground/60 font-mono mt-0.5">
                                ID: {automation.id}
                              </p>
                            </div>
                          </div>
                        ));
                      })()}
                    </div>
                  </ScrollArea>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4 text-xs text-muted-foreground">
                <div>
                  <Label className="text-xs">Created</Label>
                  <p>{new Date(dataSource.createdAt).toLocaleString()}</p>
                </div>
                <div>
                  <Label className="text-xs">Updated</Label>
                  <p>{new Date(dataSource.updatedAt).toLocaleString()}</p>
                </div>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="config" className="mt-4 space-y-4">
            {!hasSchema && (
              <div className="flex items-center gap-2 p-3 bg-yellow-50 dark:bg-yellow-900/20 rounded-lg text-yellow-700 dark:text-yellow-400">
                <AlertTriangle className="h-4 w-4" />
                <span className="text-sm">
                  No schema loaded. Update the configuration and refresh to introspect.
                </span>
              </div>
            )}

            {dataSource.type === 'rest' && (() => {
              const config = dataSource.config as RestConfig;
              const currentSpecUrl = config.specUrl || config.docsUrl || '';
              // Check config.baseUrl first, then fall back to parsed schema baseUrl
              const parsedBaseUrl = (dataSource.schema?.parsed as { baseUrl?: string })?.baseUrl;
              const currentBaseUrl = config.baseUrl || parsedBaseUrl || '';
              const currentHeaders = config.headers || {};
              const headerEntries = Object.entries(currentHeaders);
              const currentAuthHeader = headerEntries.length > 0 ? headerEntries[0][0] : '';
              const currentAuthValue = headerEntries.length > 0 ? headerEntries[0][1] : '';
              
              return (
                <div className="space-y-4">
                  <div>
                    <Label>API URL / Docs URL</Label>
                    {isEditing ? (
                      <Input
                        value={restUrl}
                        onChange={(e) => setRestUrl(e.target.value)}
                        placeholder="https://api.example.com/docs"
                        className="mt-1"
                      />
                    ) : (
                      <p className="text-sm font-mono mt-1 px-3 py-2 bg-muted rounded break-all">
                        {currentSpecUrl || <span className="text-muted-foreground italic">Not set</span>}
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground mt-1">
                      OpenAPI spec URL, Swagger UI, or API documentation page
                    </p>
                  </div>
                  <div>
                    <Label className="flex items-center gap-2">
                      Base URL
                      {!config.baseUrl && parsedBaseUrl && (
                        <Badge variant="outline" className="text-xs">From spec</Badge>
                      )}
                    </Label>
                    {isEditing ? (
                      <Input
                        value={restBaseUrl}
                        onChange={(e) => setRestBaseUrl(e.target.value)}
                        placeholder="https://api.example.com"
                        className="mt-1"
                      />
                    ) : (
                      <p className="text-sm font-mono mt-1 px-3 py-2 bg-muted rounded break-all">
                        {currentBaseUrl || <span className="text-muted-foreground italic">Not set</span>}
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground mt-1">
                      {config.baseUrl ? 'Custom base URL for API calls' : 'Extracted from OpenAPI spec (can be overridden)'}
                    </p>
                  </div>
                  <Separator />
                  <div>
                    <Label className="flex items-center gap-2">
                      Authorization
                      {currentAuthHeader && currentAuthValue && (
                        <Badge variant="secondary" className="text-xs">Configured</Badge>
                      )}
                    </Label>
                    <p className="text-xs text-muted-foreground mb-2">
                      Add authentication headers for API requests
                    </p>
                    {isEditing ? (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label className="text-xs text-muted-foreground mb-1">Header Name</Label>
                          <Input
                            value={authHeader}
                            onChange={(e) => setAuthHeader(e.target.value)}
                            placeholder="e.g. Authorization"
                            className="text-sm"
                          />
                        </div>
                        <div>
                          <Label className="text-xs text-muted-foreground mb-1">Header Value</Label>
                          <Input
                            value={authValue}
                            onChange={(e) => setAuthValue(e.target.value)}
                            placeholder="e.g. Bearer your-token"
                            className="text-sm"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label className="text-xs text-muted-foreground">Header Name</Label>
                          <p className="text-sm font-mono mt-1 px-2 py-1.5 bg-muted rounded">
                            {currentAuthHeader || <span className="text-muted-foreground italic">Not set</span>}
                          </p>
                        </div>
                        <div>
                          <Label className="text-xs text-muted-foreground">Header Value</Label>
                          <p className="text-sm font-mono mt-1 px-2 py-1.5 bg-muted rounded">
                            {currentAuthValue ? '••••••••••••' : <span className="text-muted-foreground italic">Not set</span>}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {dataSource.type === 'graphql' && (() => {
              const config = dataSource.config as GraphQLConfig;
              const currentEndpoint = config.endpoint || '';
              const currentHeaders = config.headers || {};
              const headerEntries = Object.entries(currentHeaders);
              const currentAuthHeader = headerEntries.length > 0 ? headerEntries[0][0] : '';
              const currentAuthValue = headerEntries.length > 0 ? headerEntries[0][1] : '';
              
              return (
                <div className="space-y-4">
                  <div>
                    <Label>GraphQL Endpoint</Label>
                    {isEditing ? (
                      <Input
                        value={graphqlEndpoint}
                        onChange={(e) => setGraphqlEndpoint(e.target.value)}
                        placeholder="https://api.example.com/graphql"
                        className="mt-1"
                      />
                    ) : (
                      <p className="text-sm font-mono mt-1 px-3 py-2 bg-muted rounded break-all">
                        {currentEndpoint || <span className="text-muted-foreground italic">Not set</span>}
                      </p>
                    )}
                  </div>
                  <Separator />
                  <div>
                    <Label className="flex items-center gap-2">
                      Authorization
                      {currentAuthHeader && currentAuthValue && (
                        <Badge variant="secondary" className="text-xs">Configured</Badge>
                      )}
                    </Label>
                    <p className="text-xs text-muted-foreground mb-2">
                      Add authentication headers for GraphQL requests
                    </p>
                    {isEditing ? (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label className="text-xs text-muted-foreground mb-1">Header Name</Label>
                          <Input
                            value={authHeader}
                            onChange={(e) => setAuthHeader(e.target.value)}
                            placeholder="e.g. Authorization"
                            className="text-sm"
                          />
                        </div>
                        <div>
                          <Label className="text-xs text-muted-foreground mb-1">Header Value</Label>
                          <Input
                            value={authValue}
                            onChange={(e) => setAuthValue(e.target.value)}
                            placeholder="e.g. Bearer your-token"
                            className="text-sm"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label className="text-xs text-muted-foreground">Header Name</Label>
                          <p className="text-sm font-mono mt-1 px-2 py-1.5 bg-muted rounded">
                            {currentAuthHeader || <span className="text-muted-foreground italic">Not set</span>}
                          </p>
                        </div>
                        <div>
                          <Label className="text-xs text-muted-foreground">Header Value</Label>
                          <p className="text-sm font-mono mt-1 px-2 py-1.5 bg-muted rounded">
                            {currentAuthValue ? '••••••••••••' : <span className="text-muted-foreground italic">Not set</span>}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {dataSource.type === 'postgresql' && (() => {
              const config = dataSource.config as PostgreSQLConfig;
              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label className="text-xs text-muted-foreground">Host</Label>
                      <p className="text-sm font-mono mt-1 px-3 py-2 bg-muted rounded">{config.host}</p>
                    </div>
                    <div>
                      <Label className="text-xs text-muted-foreground">Port</Label>
                      <p className="text-sm font-mono mt-1 px-3 py-2 bg-muted rounded">{config.port}</p>
                    </div>
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Database</Label>
                    <p className="text-sm font-mono mt-1 px-3 py-2 bg-muted rounded">{config.database}</p>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label className="text-xs text-muted-foreground">Username</Label>
                      <p className="text-sm font-mono mt-1 px-3 py-2 bg-muted rounded">{config.username}</p>
                    </div>
                    <div>
                      <Label className="text-xs text-muted-foreground">Password</Label>
                      <p className="text-sm font-mono mt-1 px-3 py-2 bg-muted rounded">••••••••</p>
                    </div>
                  </div>
                  {config.ssl && (
                    <div>
                      <Badge variant="outline" className="text-xs">SSL Enabled</Badge>
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Connection details are read-only. Delete and recreate to change.
                  </p>
                </div>
              );
            })()}
          </TabsContent>

          <TabsContent value="schema" className="mt-4 overflow-hidden">
            <div className="space-y-2 max-w-full overflow-hidden">
              <div className="flex items-center justify-between">
                <Label className="text-sm">Raw Schema</Label>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => copyToClipboard(getSchemaPreview())}
                >
                  <Copy className="h-3 w-3 mr-1" />
                  Copy
                </Button>
              </div>
              <ScrollArea className="h-[300px] rounded-lg border">
                <pre className="p-4 text-xs font-mono whitespace-pre-wrap break-all overflow-hidden" style={{ wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                  {getSchemaPreview()}
                </pre>
              </ScrollArea>
            </div>
          </TabsContent>
        </Tabs>

        <Separator />

        <DialogFooter className="flex justify-between sm:justify-between">
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleRefresh}
              disabled={isRefreshing}
            >
              {isRefreshing ? (
                <Loader2 className="h-4 w-4 mr-1 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4 mr-1" />
              )}
              Refresh Schema
            </Button>
          </div>
          <div className="flex gap-2">
            {isEditing ? (
              <>
                <Button variant="ghost" size="sm" onClick={() => setIsEditing(false)}>
                  Cancel
                </Button>
                <Button size="sm" onClick={handleSave} disabled={isSaving}>
                  {isSaving ? (
                    <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4 mr-1" />
                  )}
                  Save
                </Button>
              </>
            ) : (
              <Button variant="outline" size="sm" onClick={() => setIsEditing(true)}>
                Edit
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

