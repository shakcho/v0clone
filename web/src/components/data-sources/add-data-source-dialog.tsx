'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { ScrollArea } from '@/components/ui/scroll-area';
import { dataSourcesApi, type CreateDataSourceData } from '@/lib/api';
import { useStore } from '@/lib/store';
import { Plus, Database, Globe, GitBranch, Loader2, CheckCircle, XCircle, ChevronDown, ChevronUp, Bot, Table2 } from 'lucide-react';
import { toast } from 'sonner';

interface AddDataSourceDialogProps {
  projectId?: string; // Optional - if not provided, creates a global data source
}

export function AddDataSourceDialog({ projectId }: AddDataSourceDialogProps) {
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'rest' | 'graphql' | 'postgresql' | 'kognitos'>('postgresql');
  const [isLoading, setIsLoading] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<'idle' | 'testing' | 'success' | 'error'>('idle');
  const { addDataSource } = useStore();

  // Form states
  const [name, setName] = useState('');
  
  // REST - Simple: just URL and optional spec/headers
  const [restUrl, setRestUrl] = useState('');
  const [restSpec, setRestSpec] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [authHeader, setAuthHeader] = useState('');
  const [authValue, setAuthValue] = useState('');
  
  // GraphQL
  const [graphqlEndpoint, setGraphqlEndpoint] = useState('');
  const [graphqlSchema, setGraphqlSchema] = useState('');
  
  // PostgreSQL - individual connection params
  const [pgHost, setPgHost] = useState('');
  const [pgPort, setPgPort] = useState('5432');
  const [pgDatabase, setPgDatabase] = useState('');
  const [pgUsername, setPgUsername] = useState('');
  const [pgPassword, setPgPassword] = useState('');
  const [pgSsl, setPgSsl] = useState(false);
  const [availableSchemas, setAvailableSchemas] = useState<string[]>([]);
  const [selectedSchemas, setSelectedSchemas] = useState<string[]>(['public']);
  const [availableTables, setAvailableTables] = useState<Array<{ schema: string; table: string }>>([]);
  const [selectedTables, setSelectedTables] = useState<string[]>([]);
  const [isLoadingSchemas, setIsLoadingSchemas] = useState(false);
  const [isLoadingTables, setIsLoadingTables] = useState(false);
  
  // Helper to get PostgreSQL connection params
  const getPostgresParams = () => ({
    host: pgHost,
    port: parseInt(pgPort, 10) || 5432,
    database: pgDatabase,
    username: pgUsername,
    password: pgPassword,
    ssl: pgSsl,
  });

  // Kognitos
  const [kognitosOrgId, setKognitosOrgId] = useState('');
  const [kognitosWorkspaceId, setKognitosWorkspaceId] = useState('');
  const [kognitosApiKey, setKognitosApiKey] = useState('');

  const loadTables = async (schemas: string[]) => {
    if (!pgHost || !pgDatabase || schemas.length === 0) return;
    
    setIsLoadingTables(true);
    try {
      const { tables } = await dataSourcesApi.getPostgresTables(getPostgresParams(), schemas);
      setAvailableTables(tables);
      // Select all tables by default
      setSelectedTables(tables.map(t => `${t.schema}.${t.table}`));
    } catch (error) {
      toast.error('Failed to load tables');
    } finally {
      setIsLoadingTables(false);
    }
  };

  const handleSchemaToggle = async (schema: string, checked: boolean) => {
    const newSelectedSchemas = checked
      ? [...selectedSchemas, schema]
      : selectedSchemas.filter(s => s !== schema);
    
    setSelectedSchemas(newSelectedSchemas);
    
    // Reload tables when schemas change
    if (newSelectedSchemas.length > 0) {
      await loadTables(newSelectedSchemas);
    } else {
      setAvailableTables([]);
      setSelectedTables([]);
    }
  };

  const handleTableToggle = (tableKey: string, checked: boolean) => {
    setSelectedTables(prev => 
      checked ? [...prev, tableKey] : prev.filter(t => t !== tableKey)
    );
  };

  const handleSelectAllTables = () => {
    if (selectedTables.length === availableTables.length) {
      setSelectedTables([]);
    } else {
      setSelectedTables(availableTables.map(t => `${t.schema}.${t.table}`));
    }
  };

  const resetForm = () => {
    setName('');
    setRestUrl('');
    setRestSpec('');
    setShowAdvanced(false);
    setAuthHeader('');
    setAuthValue('');
    setGraphqlEndpoint('');
    setGraphqlSchema('');
    // PostgreSQL fields
    setPgHost('');
    setPgPort('5432');
    setPgDatabase('');
    setPgUsername('');
    setPgPassword('');
    setPgSsl(false);
    setAvailableSchemas([]);
    setSelectedSchemas(['public']);
    setAvailableTables([]);
    setSelectedTables([]);
    setKognitosOrgId('');
    setKognitosWorkspaceId('');
    setKognitosApiKey('');
    setConnectionStatus('idle');
  };

  const testConnection = async () => {
    if (activeTab === 'postgresql') {
      if (!pgHost || !pgDatabase || !pgUsername) {
        toast.error('Please fill in host, database, and username');
        return;
      }

      setConnectionStatus('testing');
      try {
        const params = getPostgresParams();
        const result = await dataSourcesApi.validatePostgres(params);
        if (result.valid) {
          setConnectionStatus('success');
          toast.success('Connection successful! Loading schemas...');
          
          // Fetch available schemas on successful connection
          setIsLoadingSchemas(true);
          try {
            const { schemas } = await dataSourcesApi.getPostgresSchemas(params);
            setAvailableSchemas(schemas);
            // Default to 'public' if available
            if (schemas.includes('public')) {
              setSelectedSchemas(['public']);
              // Also fetch tables for public schema
              await loadTables(['public']);
            } else if (schemas.length > 0) {
              setSelectedSchemas([schemas[0]]);
              await loadTables([schemas[0]]);
            }
          } catch (schemaError) {
            toast.error('Failed to load schemas');
          } finally {
            setIsLoadingSchemas(false);
          }
        } else {
          setConnectionStatus('error');
          toast.error(result.error || 'Connection failed');
        }
      } catch (error) {
        setConnectionStatus('error');
        toast.error(error instanceof Error ? error.message : 'Connection test failed');
      }
    } else if (activeTab === 'kognitos') {
      if (!kognitosOrgId || !kognitosWorkspaceId || !kognitosApiKey) {
        toast.error('Please fill in all Kognitos fields');
        return;
      }

      setConnectionStatus('testing');
      try {
        const result = await dataSourcesApi.validateKognitos(kognitosOrgId, kognitosWorkspaceId, kognitosApiKey);
        if (result.valid) {
          setConnectionStatus('success');
          toast.success('Connection successful');
        } else {
          setConnectionStatus('error');
          toast.error(result.error || 'Connection failed');
        }
      } catch (error) {
        setConnectionStatus('error');
        toast.error(error instanceof Error ? error.message : 'Connection test failed');
      }
    }
  };

  const handleSubmit = async () => {
    if (!name.trim()) {
      toast.error('Name is required');
      return;
    }

    let config: CreateDataSourceData['config'];

    switch (activeTab) {
      case 'rest':
        if (!restUrl && !restSpec) {
          toast.error('Please provide an API URL or paste a spec');
          return;
        }
        
        // Build headers if auth is provided
        const headers: Record<string, string> = {};
        if (authHeader && authValue) {
          headers[authHeader] = authValue;
        }
        
        // Let the backend figure out what type of URL this is
        config = {
          type: 'rest',
          // If it looks like a spec URL, use specUrl, otherwise use baseUrl
          // Backend will auto-detect and handle appropriately
          specUrl: restUrl || undefined,
          specContent: restSpec || undefined,
          headers: Object.keys(headers).length > 0 ? headers : undefined,
        };
        break;

      case 'graphql':
        if (!graphqlEndpoint && !graphqlSchema) {
          toast.error('Please provide a GraphQL endpoint or schema');
          return;
        }
        config = {
          type: 'graphql',
          endpoint: graphqlEndpoint || undefined,
          schemaContent: graphqlSchema || undefined,
        };
        break;

      case 'postgresql':
        if (!pgHost || !pgDatabase || !pgUsername) {
          toast.error('Host, database, and username are required');
          return;
        }
        if (connectionStatus !== 'success') {
          toast.error('Please test the connection first');
          return;
        }
        if (selectedTables.length === 0) {
          toast.error('Please select at least one table');
          return;
        }
        config = {
          type: 'postgresql',
          host: pgHost,
          port: parseInt(pgPort, 10) || 5432,
          database: pgDatabase,
          username: pgUsername,
          password: pgPassword,
          ssl: pgSsl || undefined,
          selectedSchemas: selectedSchemas.length > 0 ? selectedSchemas : undefined,
          selectedTables: selectedTables.length > 0 
            ? selectedTables.map(t => t.split('.')[1]) // Extract just table names
            : undefined,
        };
        break;

      case 'kognitos':
        if (!kognitosOrgId || !kognitosWorkspaceId || !kognitosApiKey) {
          toast.error('All Kognitos fields are required');
          return;
        }
        config = {
          type: 'kognitos',
          organizationId: kognitosOrgId,
          workspaceId: kognitosWorkspaceId,
          apiKey: kognitosApiKey,
        };
        break;
    }

    setIsLoading(true);
    try {
      const { dataSource } = await dataSourcesApi.create({
        projectId: projectId || undefined, // undefined creates a global data source
        type: activeTab,
        name,
        config,
      });

      // Introspect the data source
      toast.info('Introspecting data source...');
      const { dataSource: introspected } = await dataSourcesApi.introspect(dataSource.id);
      
      addDataSource(introspected);
      toast.success('Data source added successfully');
      setOpen(false);
      resetForm();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to add data source');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus className="mr-2 h-4 w-4" />
          Add Data Source
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add Data Source</DialogTitle>
          <DialogDescription>
            Connect your API or database to generate UI components.
          </DialogDescription>
        </DialogHeader>

        <Tabs value={activeTab} onValueChange={(v) => { setActiveTab(v as typeof activeTab); setConnectionStatus('idle'); }}>
          <TabsList className="grid w-full grid-cols-4">
            <TabsTrigger value="postgresql" className="gap-2">
              <Database className="h-4 w-4" />
              PostgreSQL
            </TabsTrigger>
            <TabsTrigger value="rest" className="gap-2">
              <Globe className="h-4 w-4" />
              REST API
            </TabsTrigger>
            <TabsTrigger value="graphql" className="gap-2">
              <GitBranch className="h-4 w-4" />
              GraphQL
            </TabsTrigger>
            <TabsTrigger value="kognitos" className="gap-2">
              <Bot className="h-4 w-4" />
              Kognitos
            </TabsTrigger>
          </TabsList>

          <div className="mt-4 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input
                id="name"
                placeholder="My Data Source"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            {/* PostgreSQL */}
            <TabsContent value="postgresql" className="mt-0 space-y-4">
              {/* Connection params grid */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="pgHost" className="text-sm">Host</Label>
                  <Input
                    id="pgHost"
                    placeholder="localhost"
                    value={pgHost}
                    onChange={(e) => {
                      setPgHost(e.target.value);
                      setConnectionStatus('idle');
                    }}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pgPort" className="text-sm">Port</Label>
                  <Input
                    id="pgPort"
                    placeholder="5432"
                    value={pgPort}
                    onChange={(e) => {
                      setPgPort(e.target.value);
                      setConnectionStatus('idle');
                    }}
                  />
                </div>
              </div>
              
              <div className="space-y-1.5">
                <Label htmlFor="pgDatabase" className="text-sm">Database</Label>
                <Input
                  id="pgDatabase"
                  placeholder="mydb"
                  value={pgDatabase}
                  onChange={(e) => {
                    setPgDatabase(e.target.value);
                    setConnectionStatus('idle');
                  }}
                />
              </div>
              
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="pgUsername" className="text-sm">Username</Label>
                  <Input
                    id="pgUsername"
                    placeholder="postgres"
                    value={pgUsername}
                    onChange={(e) => {
                      setPgUsername(e.target.value);
                      setConnectionStatus('idle');
                    }}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pgPassword" className="text-sm">Password</Label>
                  <Input
                    id="pgPassword"
                    type="password"
                    placeholder="••••••••"
                    value={pgPassword}
                    onChange={(e) => {
                      setPgPassword(e.target.value);
                      setConnectionStatus('idle');
                    }}
                  />
                </div>
              </div>
              
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 cursor-pointer">
                  <Checkbox
                    checked={pgSsl}
                    onCheckedChange={(checked) => {
                      setPgSsl(!!checked);
                      setConnectionStatus('idle');
                    }}
                  />
                  <span className="text-sm text-muted-foreground">Use SSL</span>
                </label>
                <Button
                  type="button"
                  variant="outline"
                  onClick={testConnection}
                  disabled={connectionStatus === 'testing'}
                >
                  {connectionStatus === 'testing' ? (
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  ) : connectionStatus === 'success' ? (
                    <CheckCircle className="h-4 w-4 text-green-500 mr-2" />
                  ) : connectionStatus === 'error' ? (
                    <XCircle className="h-4 w-4 text-red-500 mr-2" />
                  ) : null}
                  {connectionStatus === 'success' ? 'Connected' : 'Connect'}
                </Button>
              </div>
              
              <p className="text-xs text-muted-foreground">
                Read-only access recommended. We only query table schemas.
              </p>

              {/* Schema Selection - shown after successful connection */}
              {connectionStatus === 'success' && availableSchemas.length > 0 && (
                <div className="space-y-3 pt-2 border-t">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label className="text-sm font-medium">Select Schemas</Label>
                      {isLoadingSchemas && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {availableSchemas.map((schema) => (
                        <label
                          key={schema}
                          className={`flex items-center gap-2 px-3 py-1.5 rounded-md border cursor-pointer transition-colors ${
                            selectedSchemas.includes(schema)
                              ? 'bg-primary/10 border-primary text-primary'
                              : 'bg-muted/50 border-transparent hover:border-muted-foreground/30'
                          }`}
                        >
                          <Checkbox
                            checked={selectedSchemas.includes(schema)}
                            onCheckedChange={(checked) => handleSchemaToggle(schema, !!checked)}
                            className="h-3.5 w-3.5"
                          />
                          <span className="text-sm">{schema}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  {/* Table Selection */}
                  {selectedSchemas.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Label className="text-sm font-medium">
                          Select Tables
                          {availableTables.length > 0 && (
                            <span className="ml-2 text-muted-foreground font-normal">
                              ({selectedTables.length}/{availableTables.length})
                            </span>
                          )}
                        </Label>
                        <div className="flex items-center gap-2">
                          {isLoadingTables && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
                          {availableTables.length > 0 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-xs"
                              onClick={handleSelectAllTables}
                            >
                              {selectedTables.length === availableTables.length ? 'Deselect All' : 'Select All'}
                            </Button>
                          )}
                        </div>
                      </div>
                      
                      {availableTables.length > 0 ? (
                        <ScrollArea className="h-[160px] rounded-md border">
                          <div className="p-2 space-y-1">
                            {availableTables.map((t) => {
                              const tableKey = `${t.schema}.${t.table}`;
                              const isSelected = selectedTables.includes(tableKey);
                              return (
                                <label
                                  key={tableKey}
                                  className={`flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer transition-colors ${
                                    isSelected ? 'bg-primary/5' : 'hover:bg-muted/50'
                                  }`}
                                >
                                  <Checkbox
                                    checked={isSelected}
                                    onCheckedChange={(checked) => handleTableToggle(tableKey, !!checked)}
                                    className="h-3.5 w-3.5"
                                  />
                                  <Table2 className="h-3.5 w-3.5 text-muted-foreground" />
                                  <span className="text-sm font-mono">
                                    {t.schema !== 'public' && (
                                      <span className="text-muted-foreground">{t.schema}.</span>
                                    )}
                                    {t.table}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </ScrollArea>
                      ) : !isLoadingTables ? (
                        <p className="text-xs text-muted-foreground py-4 text-center">
                          No tables found in selected schemas
                        </p>
                      ) : null}
                    </div>
                  )}
                </div>
              )}
            </TabsContent>

            {/* REST API - Simplified */}
            <TabsContent value="rest" className="mt-0 space-y-4">
              <div className="space-y-2">
                <Label htmlFor="restUrl">API URL</Label>
                <Input
                  id="restUrl"
                  placeholder="https://api.example.com or https://api.example.com/openapi.json"
                  value={restUrl}
                  onChange={(e) => setRestUrl(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Paste any URL - we&apos;ll auto-detect if it&apos;s an OpenAPI spec or base URL
                </p>
              </div>

              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t" />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-background px-2 text-muted-foreground">Or paste spec</span>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="restSpec">OpenAPI/Swagger Spec (optional)</Label>
                <Textarea
                  id="restSpec"
                  placeholder='{"openapi": "3.0.0", ...}'
                  value={restSpec}
                  onChange={(e) => setRestSpec(e.target.value)}
                  rows={4}
                  className="font-mono text-sm max-h-40 overflow-y-auto overflow-x-hidden resize-none whitespace-pre-wrap break-all"
                />
              </div>

              {/* Collapsible Advanced Section */}
              <div className="border rounded-md">
                <button
                  type="button"
                  className="flex items-center justify-between w-full p-3 text-sm text-left hover:bg-muted/50"
                  onClick={() => setShowAdvanced(!showAdvanced)}
                >
                  <span className="text-muted-foreground">Authentication (optional)</span>
                  {showAdvanced ? (
                    <ChevronUp className="h-4 w-4 text-muted-foreground" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-muted-foreground" />
                  )}
                </button>
                {showAdvanced && (
                  <div className="p-3 pt-0 space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label htmlFor="authHeader" className="text-xs">Header Name</Label>
                        <Input
                          id="authHeader"
                          placeholder="Authorization"
                          value={authHeader}
                          onChange={(e) => setAuthHeader(e.target.value)}
                          className="h-8 text-sm"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="authValue" className="text-xs">Value</Label>
                        <Input
                          id="authValue"
                          type="password"
                          placeholder="Bearer token..."
                          value={authValue}
                          onChange={(e) => setAuthValue(e.target.value)}
                          className="h-8 text-sm"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </TabsContent>

            {/* GraphQL */}
            <TabsContent value="graphql" className="mt-0 space-y-4">
              <div className="space-y-2">
                <Label htmlFor="graphqlEndpoint">GraphQL Endpoint</Label>
                <Input
                  id="graphqlEndpoint"
                  placeholder="https://api.example.com/graphql"
                  value={graphqlEndpoint}
                  onChange={(e) => setGraphqlEndpoint(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  We&apos;ll run an introspection query to fetch the schema.
                </p>
              </div>
              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t" />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-background px-2 text-muted-foreground">Or paste schema</span>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="graphqlSchema">GraphQL Schema (SDL)</Label>
                <Textarea
                  id="graphqlSchema"
                  placeholder="type Query { ... }"
                  value={graphqlSchema}
                  onChange={(e) => setGraphqlSchema(e.target.value)}
                  rows={4}
                  className="font-mono text-sm max-h-40 overflow-y-auto overflow-x-hidden resize-none whitespace-pre-wrap break-all"
                />
              </div>
            </TabsContent>

            {/* Kognitos */}
            <TabsContent value="kognitos" className="mt-0 space-y-4">
              <div className="space-y-2">
                <Label htmlFor="kognitosOrgId">Organization ID</Label>
                <Input
                  id="kognitosOrgId"
                  placeholder="org_abc123..."
                  value={kognitosOrgId}
                  onChange={(e) => {
                    setKognitosOrgId(e.target.value);
                    setConnectionStatus('idle');
                  }}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="kognitosWorkspaceId">Workspace ID</Label>
                <Input
                  id="kognitosWorkspaceId"
                  placeholder="ws_xyz789..."
                  value={kognitosWorkspaceId}
                  onChange={(e) => {
                    setKognitosWorkspaceId(e.target.value);
                    setConnectionStatus('idle');
                  }}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="kognitosApiKey">API Key</Label>
                <div className="flex gap-2">
                  <Input
                    id="kognitosApiKey"
                    type="password"
                    placeholder="Your Kognitos API key"
                    value={kognitosApiKey}
                    onChange={(e) => {
                      setKognitosApiKey(e.target.value);
                      setConnectionStatus('idle');
                    }}
                    className="flex-1"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={testConnection}
                    disabled={connectionStatus === 'testing'}
                  >
                    {connectionStatus === 'testing' ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : connectionStatus === 'success' ? (
                      <CheckCircle className="h-4 w-4 text-green-500" />
                    ) : connectionStatus === 'error' ? (
                      <XCircle className="h-4 w-4 text-red-500" />
                    ) : (
                      'Test'
                    )}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Get your API key from Kognitos Settings → API Keys
                </p>
              </div>
            </TabsContent>
          </div>
        </Tabs>

        <div className="flex justify-between pt-4">
          <Badge variant="outline" className="text-xs">
            {activeTab === 'postgresql' && 'Read-only access'}
            {activeTab === 'rest' && 'Auto-detect spec'}
            {activeTab === 'graphql' && 'Introspection'}
            {activeTab === 'kognitos' && 'Automations'}
          </Badge>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSubmit} disabled={isLoading}>
              {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Add Data Source
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
