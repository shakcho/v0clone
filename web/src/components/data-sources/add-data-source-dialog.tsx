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
import { dataSourcesApi, type CreateDataSourceData } from '@/lib/api';
import { useStore } from '@/lib/store';
import { Plus, Database, Globe, GitBranch, Loader2, CheckCircle, XCircle, ChevronDown, ChevronUp } from 'lucide-react';
import { toast } from 'sonner';

interface AddDataSourceDialogProps {
  projectId?: string; // Optional - if not provided, creates a global data source
}

export function AddDataSourceDialog({ projectId }: AddDataSourceDialogProps) {
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'rest' | 'graphql' | 'postgresql'>('postgresql');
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
  
  // PostgreSQL
  const [connectionString, setConnectionString] = useState('');

  const resetForm = () => {
    setName('');
    setRestUrl('');
    setRestSpec('');
    setShowAdvanced(false);
    setAuthHeader('');
    setAuthValue('');
    setGraphqlEndpoint('');
    setGraphqlSchema('');
    setConnectionString('');
    setConnectionStatus('idle');
  };

  const testConnection = async () => {
    if (!connectionString) {
      toast.error('Please enter a connection string');
      return;
    }

    setConnectionStatus('testing');
    try {
      const result = await dataSourcesApi.validatePostgres(connectionString);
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
        if (!connectionString) {
          toast.error('Connection string is required');
          return;
        }
        config = {
          type: 'postgresql',
          connectionString,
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

        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as typeof activeTab)}>
          <TabsList className="grid w-full grid-cols-3">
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
              <div className="space-y-2">
                <Label htmlFor="connectionString">Connection String</Label>
                <div className="flex gap-2">
                  <Input
                    id="connectionString"
                    type="password"
                    placeholder="postgresql://user:password@host:5432/database"
                    value={connectionString}
                    onChange={(e) => {
                      setConnectionString(e.target.value);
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
                  Read-only access recommended. We only query table schemas.
                </p>
              </div>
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
          </div>
        </Tabs>

        <div className="flex justify-between pt-4">
          <Badge variant="outline" className="text-xs">
            {activeTab === 'postgresql' && 'Read-only access'}
            {activeTab === 'rest' && 'Auto-detect spec'}
            {activeTab === 'graphql' && 'Introspection'}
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
