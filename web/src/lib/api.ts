const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:7333';

async function fetcher<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${url}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Unknown error' }));
    throw new Error(error.error || `HTTP ${response.status}`);
  }

  return response.json();
}

// Projects
export const projectsApi = {
  list: () => fetcher<{ projects: Project[] }>('/api/projects'),
  get: (id: string) => fetcher<{ project: Project }>(`/api/projects/${id}`),
  create: (data: CreateProjectData) =>
    fetcher<{ project: Project }>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  update: (id: string, data: UpdateProjectData) =>
    fetcher<{ project: Project }>(`/api/projects/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  delete: (id: string) =>
    fetcher<{ success: boolean }>(`/api/projects/${id}`, { method: 'DELETE' }),
};

// Data Sources
export const dataSourcesApi = {
  list: (projectId?: string, includeGlobal = false) => {
    const params = new URLSearchParams();
    if (projectId) params.append('projectId', projectId);
    if (includeGlobal) params.append('includeGlobal', 'true');
    const query = params.toString();
    return fetcher<{ dataSources: DataSource[] }>(
      `/api/data-sources${query ? `?${query}` : ''}`
    );
  },
  get: (id: string) => fetcher<{ dataSource: DataSource }>(`/api/data-sources/${id}`),
  create: (data: CreateDataSourceData) =>
    fetcher<{ dataSource: DataSource }>('/api/data-sources', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  update: (id: string, data: UpdateDataSourceData) =>
    fetcher<{ dataSource: DataSource }>(`/api/data-sources/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  introspect: (id: string) =>
    fetcher<{ dataSource: DataSource }>(`/api/data-sources/${id}/introspect`, {
      method: 'POST',
    }),
  delete: (id: string) =>
    fetcher<{ success: boolean }>(`/api/data-sources/${id}`, { method: 'DELETE' }),
  // Link/unlink data sources to projects
  link: (projectId: string, dataSourceId: string) =>
    fetcher<{ success: boolean }>('/api/data-sources/link', {
      method: 'POST',
      body: JSON.stringify({ projectId, dataSourceId }),
    }),
  unlink: (projectId: string, dataSourceId: string) =>
    fetcher<{ success: boolean }>(`/api/data-sources/link/${projectId}/${dataSourceId}`, {
      method: 'DELETE',
    }),
  getLinked: (projectId: string) =>
    fetcher<{ dataSources: DataSource[] }>(`/api/data-sources/linked/${projectId}`),
  validatePostgres: (params: PostgreSQLConnectionParams) =>
    fetcher<{ valid: boolean; error?: string }>('/api/data-sources/postgresql/validate', {
      method: 'POST',
      body: JSON.stringify(params),
    }),
  getPostgresSchemas: (params: PostgreSQLConnectionParams) =>
    fetcher<{ schemas: string[] }>('/api/data-sources/postgresql/schemas', {
      method: 'POST',
      body: JSON.stringify(params),
    }),
  getPostgresTables: (params: PostgreSQLConnectionParams, schemas?: string[]) =>
    fetcher<{ tables: Array<{ schema: string; table: string }> }>(
      '/api/data-sources/postgresql/tables',
      {
        method: 'POST',
        body: JSON.stringify({ ...params, schemas }),
      }
    ),
  /** Sync PostgreSQL tables - re-introspects with selected schemas/tables */
  syncPostgresTables: (dataSourceId: string, selectedSchemas?: string[], selectedTables?: string[]) =>
    fetcher<{ dataSource: DataSource }>(`/api/data-sources/${dataSourceId}/sync-tables`, {
      method: 'POST',
      body: JSON.stringify({ selectedSchemas, selectedTables }),
    }),
  // Kognitos-specific methods
  validateKognitos: (organizationId: string, workspaceId: string, apiKey: string) =>
    fetcher<{ valid: boolean; error?: string }>('/api/data-sources/kognitos/validate', {
      method: 'POST',
      body: JSON.stringify({ organizationId, workspaceId, apiKey }),
    }),
  getKognitosAutomations: (organizationId: string, workspaceId: string, apiKey: string) =>
    fetcher<{ automations: KognitosAutomation[] }>('/api/data-sources/kognitos/automations', {
      method: 'POST',
      body: JSON.stringify({ organizationId, workspaceId, apiKey }),
    }),
  /** Sync Kognitos automations - re-fetches all automations and updates selected ones */
  syncKognitosAutomations: (dataSourceId: string, selectedAutomationIds: string[]) =>
    fetcher<{ dataSource: DataSource }>(`/api/data-sources/${dataSourceId}/sync-automations`, {
      method: 'POST',
      body: JSON.stringify({ selectedAutomationIds }),
    }),
};

// Generation stream event types
export interface GenerationTask {
  id: string;
  title: string;
  description: string;
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  startedAt?: string;
  completedAt?: string;
}

export type StreamEventType = 
  | 'init'
  | 'task_start'
  | 'task_update'
  | 'task_complete'
  | 'file_start'
  | 'file_chunk'
  | 'file_complete'
  | 'generation_complete'
  | 'thinking'
  | 'error'
  | 'done'
  | 'interrupted'
  | 'debug_prompt'
  | 'debug_response';

/**
 * A question that needs to be answered by the user before proceeding
 */
export interface PreflightQuestion {
  id: string;
  dataSourceId: string;
  dataSourceName: string;
  type: 'base_url' | 'dynamic_param' | 'parameter' | 'auth' | 'confirmation';
  paramName?: string;
  question: string;
  helpText?: string;
  inputType: 'text' | 'password' | 'select';
  options?: string[];
  required: boolean;
  defaultValue?: string;
}

/**
 * An interrupt that requires user input before proceeding
 */
export interface PreflightInterrupt {
  type: 'user_input_required' | 'api_error' | 'auth_required';
  message: string;
  questions: PreflightQuestion[];
  issues: string[];
}

export interface StreamEventHandlers {
  onInit?: (data: { generationId: string; version: number }) => void;
  onTaskStart?: (task: GenerationTask) => void;
  onTaskUpdate?: (task: GenerationTask) => void;
  onTaskComplete?: (task: GenerationTask) => void;
  onFileStart?: (data: { path: string }) => void;
  onFileChunk?: (data: { chunk: string }) => void;
  onFileComplete?: (data: { path: string }) => void;
  onThinking?: (data: { message: string }) => void;
  onGenerationComplete?: (data: { code: GeneratedCode }) => void;
  onDone?: (data: { generation: Generation }) => void;
  onError?: (data: { message: string }) => void;
  /** Called when generation is interrupted and user input is required */
  onInterrupted?: (data: { 
    generationId: string; 
    version: number; 
    interrupt: PreflightInterrupt;
    message: string;
  }) => void;
  onDebugPrompt?: (data: { label: string; content: string }) => void;
  onDebugResponse?: (data: { label: string; content: string; length: number; elapsed: string }) => void;
}

// Generations
export const generationsApi = {
  list: (projectId: string) =>
    fetcher<{ generations: Generation[] }>(`/api/generations?projectId=${projectId}`),
  get: (id: string) => fetcher<{ generation: Generation }>(`/api/generations/${id}`),
  getLatest: (projectId: string) =>
    fetcher<{ generation: Generation }>(`/api/generations/project/${projectId}/latest`),
  create: (data: CreateGenerationData) =>
    fetcher<{ generation: Generation }>('/api/generations', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  
  // Streaming generation with multi-agent orchestrator
  // Supports intelligent create/update/fix based on context
  createStream: async (data: CreateGenerationData, handlers: StreamEventHandlers): Promise<void> => {
    try {
      const response = await fetch(`${API_BASE}/api/generations/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'text/event-stream',
        },
        body: JSON.stringify(data),
      });

      // Check if we got a JSON error response
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const error = await response.json();
        throw new Error(error.error || `HTTP ${response.status}`);
      }

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error('No response body');
      }

      const decoder = new TextDecoder();
      let buffer = '';

      // Persistent state for event parsing across chunks
      let currentEvent = '';
      let currentData = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          console.log('[SSE] Stream ended');
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        
        // Process complete SSE messages (split by double newline or single newline)
        const lines = buffer.split('\n');
        buffer = lines.pop() || ''; // Keep incomplete line in buffer

        for (const line of lines) {
          // Handle both \r\n and \n line endings
          const trimmedLine = line.replace(/\r/g, '').trim();
          
          if (trimmedLine.startsWith('event:')) {
            currentEvent = trimmedLine.slice(6).trim();
          } else if (trimmedLine.startsWith('data:')) {
            // Append to currentData (in case of multi-line data)
            const dataContent = trimmedLine.slice(5).trim();
            currentData = currentData ? currentData + dataContent : dataContent;
          } else if (trimmedLine === '' && currentEvent && currentData) {
            // End of message, process it
            console.log('[SSE] Processing event:', currentEvent, 'data length:', currentData.length);
            
            try {
              const parsed = JSON.parse(currentData);
              
              switch (currentEvent) {
                case 'init':
                  handlers.onInit?.(parsed);
                  break;
                case 'task_start':
                  handlers.onTaskStart?.(parsed);
                  break;
                case 'task_update':
                  handlers.onTaskUpdate?.(parsed);
                  break;
                case 'task_complete':
                  handlers.onTaskComplete?.(parsed);
                  break;
                case 'file_start':
                  handlers.onFileStart?.(parsed);
                  break;
                case 'file_chunk':
                  handlers.onFileChunk?.(parsed);
                  break;
                case 'file_complete':
                  handlers.onFileComplete?.(parsed);
                  break;
                case 'thinking':
                  handlers.onThinking?.(parsed);
                  break;
                case 'generation_complete':
                  handlers.onGenerationComplete?.(parsed);
                  break;
                case 'done':
                  console.log('[SSE] Received done event:', parsed);
                  console.log('[SSE] Generation in done:', parsed?.generation?.id, 'files:', parsed?.generation?.generatedCode?.files?.length);
                  handlers.onDone?.(parsed);
                  break;
                case 'error':
                  console.error('[SSE] Received error event:', parsed);
                  handlers.onError?.(parsed);
                  break;
                case 'interrupted':
                  console.log('[SSE] Generation interrupted - user input required:', parsed);
                  handlers.onInterrupted?.(parsed);
                  break;
                case 'debug_prompt':
                  handlers.onDebugPrompt?.(parsed);
                  break;
                case 'debug_response':
                  handlers.onDebugResponse?.(parsed);
                  break;
                default:
                  console.log('[SSE] Unknown event type:', currentEvent, parsed);
              }
            } catch (e) {
              console.error('[SSE] Failed to parse SSE data:', e);
              console.error('[SSE] Raw data was:', currentData.substring(0, 500));
            }
            
            // Reset for next message
            currentEvent = '';
            currentData = '';
          }
        }
      }
      
      // Handle any remaining data in buffer after stream ends
      if (buffer.trim()) {
        console.log('[SSE] Processing remaining buffer after stream end:', buffer.substring(0, 100));
        const remainingLines = buffer.split('\n');
        for (const line of remainingLines) {
          const trimmedLine = line.trim();
          if (trimmedLine.startsWith('event:')) {
            currentEvent = trimmedLine.slice(6).trim();
          } else if (trimmedLine.startsWith('data:')) {
            const dataContent = trimmedLine.slice(5).trim();
            currentData = currentData ? currentData + dataContent : dataContent;
          }
        }
      }
      
      // Handle any remaining unparsed event after stream ends
      if (currentEvent && currentData) {
        console.log('[SSE] Processing remaining event after stream end:', currentEvent, 'data length:', currentData.length);
        try {
          const parsed = JSON.parse(currentData);
          
          switch (currentEvent) {
            case 'done':
              console.log('[SSE] Late done event:', parsed?.generation?.id, 'files:', parsed?.generation?.generatedCode?.files?.length);
              handlers.onDone?.(parsed);
              break;
            case 'error':
              console.error('[SSE] Late error event:', parsed);
              handlers.onError?.(parsed);
              break;
            case 'interrupted':
              console.log('[SSE] Late interrupted event:', parsed);
              handlers.onInterrupted?.(parsed);
              break;
            default:
              console.log('[SSE] Late event (unhandled):', currentEvent);
          }
        } catch (e) {
          console.error('[SSE] Failed to parse remaining data:', e);
          console.error('[SSE] Raw remaining data:', currentData.substring(0, 500));
        }
      }
    } catch (error) {
      // If streaming fails, try to provide meaningful error
      console.error('[SSE] Streaming error:', error);
      if (error instanceof Error) {
        handlers.onError?.({ message: error.message });
      } else {
        handlers.onError?.({ message: 'Streaming connection failed' });
      }
      throw error;
    }
  },

  // Resume an interrupted generation (picks up from where it left off)
  resumeStream: async (generationId: string, handlers: StreamEventHandlers): Promise<void> => {
    try {
      const response = await fetch(`${API_BASE}/api/generations/resume/${generationId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'text/event-stream',
        },
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
        throw new Error(error.error || `HTTP ${response.status}`);
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error('No response body');
      }

      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        let currentEvent = '';
        let currentData = '';

        for (const line of lines) {
          if (line.startsWith('event:')) {
            currentEvent = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            currentData = line.slice(5).trim();
          } else if (line === '' && currentEvent && currentData) {
            try {
              const parsed = JSON.parse(currentData);
              
              switch (currentEvent) {
                case 'init':
                  handlers.onInit?.(parsed);
                  break;
                case 'file_start':
                  handlers.onFileStart?.(parsed);
                  break;
                case 'file_complete':
                  handlers.onFileComplete?.(parsed);
                  break;
                case 'thinking':
                  handlers.onThinking?.(parsed);
                  break;
                case 'generation_complete':
                  handlers.onGenerationComplete?.(parsed);
                  break;
                case 'done':
                  handlers.onDone?.(parsed);
                  break;
                case 'error':
                  handlers.onError?.(parsed);
                  break;
              }
            } catch (e) {
              console.error('Failed to parse SSE data:', e);
            }
            currentEvent = '';
            currentData = '';
          }
        }
      }
    } catch (error) {
      if (error instanceof Error) {
        handlers.onError?.({ message: error.message });
      } else {
        handlers.onError?.({ message: 'Resume connection failed' });
      }
      throw error;
    }
  },

  iterate: (id: string, feedback: string) =>
    fetcher<{ generation: Generation }>(`/api/generations/${id}/iterate`, {
      method: 'POST',
      body: JSON.stringify({ feedback }),
    }),
  rollback: (id: string) =>
    fetcher<{ generation: Generation }>(`/api/generations/${id}/rollback`, {
      method: 'POST',
    }),

  // Download generation as a complete Next.js project
  download: async (id: string): Promise<void> => {
    const response = await fetch(`${API_BASE}/api/generations/${id}/download`);
    
    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'Download failed' }));
      throw new Error(error.error || `HTTP ${response.status}`);
    }
    
    // Get the filename from Content-Disposition header
    const contentDisposition = response.headers.get('Content-Disposition');
    const filenameMatch = contentDisposition?.match(/filename="(.+)"/);
    const filename = filenameMatch?.[1] || 'generated-app.zip';
    
    // Create blob and trigger download
    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
  },

  // Fix error in generated code (streaming)
  fixStream: async (
    generationId: string,
    error: {
      type: string;
      message: string;
      file?: string;
      line?: number;
      column?: number;
      stack?: string;
    },
    handlers: StreamEventHandlers
  ): Promise<void> => {
    try {
      const response = await fetch(`${API_BASE}/api/generations/fix`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'text/event-stream',
        },
        body: JSON.stringify({ generationId, error }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ error: 'Unknown error' }));
        throw new Error(errorData.error || `HTTP ${response.status}`);
      }

      if (!response.body) {
        throw new Error('No response body');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        let currentEvent = '';
        let currentData = '';

        for (const line of lines) {
          if (line.startsWith('event: ')) {
            currentEvent = line.slice(7);
          } else if (line.startsWith('data: ')) {
            currentData = line.slice(6);
          } else if (line === '' && currentEvent && currentData) {
            try {
              const parsed = JSON.parse(currentData);
              
              switch (currentEvent) {
                case 'init':
                  handlers.onInit?.(parsed);
                  break;
                case 'thinking':
                  handlers.onThinking?.(parsed);
                  break;
                case 'file_start':
                  handlers.onFileStart?.(parsed);
                  break;
                case 'file_complete':
                  handlers.onFileComplete?.(parsed);
                  break;
                case 'generation_complete':
                  handlers.onGenerationComplete?.(parsed);
                  break;
                case 'done':
                  handlers.onDone?.(parsed);
                  break;
                case 'error':
                  handlers.onError?.(parsed);
                  break;
                case 'debug_prompt':
                  handlers.onDebugPrompt?.(parsed);
                  break;
                case 'debug_response':
                  handlers.onDebugResponse?.(parsed);
                  break;
              }
            } catch (e) {
              console.error('Failed to parse fix SSE data:', e);
            }
            
            currentEvent = '';
            currentData = '';
          }
        }
      }
    } catch (error) {
      if (error instanceof Error) {
        handlers.onError?.({ message: error.message });
      } else {
        handlers.onError?.({ message: 'Fix streaming failed' });
      }
      throw error;
    }
  },
};

// Deployments
export const deploymentsApi = {
  list: (projectId: string) =>
    fetcher<{ deployments: Deployment[] }>(`/api/deployments?projectId=${projectId}`),
  get: (id: string) => fetcher<{ deployment: Deployment }>(`/api/deployments/${id}`),
  create: (generationId: string, vercelToken?: string) =>
    fetcher<{ deployment: Deployment }>('/api/deployments', {
      method: 'POST',
      body: JSON.stringify({ generationId, vercelToken }),
    }),
  cancel: (id: string) =>
    fetcher<{ deployment: Deployment }>(`/api/deployments/${id}/cancel`, {
      method: 'POST',
    }),
};

// Preview
export const previewApi = {
  start: (generationId: string) =>
    fetcher<{ session: PreviewSession }>('/api/preview/start', {
      method: 'POST',
      body: JSON.stringify({ generationId }),
    }),
  stop: (generationId: string) =>
    fetcher<{ session: PreviewSession }>('/api/preview/stop', {
      method: 'POST',
      body: JSON.stringify({ generationId }),
    }),
  status: (generationId: string) =>
    fetcher<{ session: PreviewSession; error?: PreviewErrorInfo }>(`/api/preview/status/${generationId}`),
  clearError: (generationId: string) =>
    fetcher<{ success: boolean }>(`/api/preview/clear-error/${generationId}`, {
      method: 'POST',
    }),
  listActive: () => fetcher<{ sessions: PreviewSession[] }>('/api/preview/active'),
};

interface PreviewErrorInfo {
  type: string;
  message: string;
  file?: string;
  line?: number;
  timestamp: string;
}

// Types
export interface Project {
  id: string;
  name: string;
  description?: string;
  designSystem: 'shadcn' | 'custom';
  selectedDataSources: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateProjectData {
  name: string;
  description?: string;
  designSystem?: 'shadcn' | 'custom';
}

export interface UpdateProjectData {
  name?: string;
  description?: string;
  designSystem?: 'shadcn' | 'custom';
  selectedDataSources?: string[];
}

export interface DataSource {
  id: string;
  projectId?: string | null; // Optional - null means global/shared data source
  type: 'rest' | 'graphql' | 'postgresql' | 'kognitos';
  name: string;
  description?: string;
  config: RestConfig | GraphQLConfig | PostgreSQLConfig | KognitosConfig;
  schema?: {
    raw: string;
    parsed: unknown;
  };
  createdAt: string;
  updatedAt: string;
}

// Simplified REST config - backend auto-detects URL type
export interface RestConfig {
  type: 'rest';
  specUrl?: string;
  specContent?: string;
  baseUrl?: string;
  docsUrl?: string;
  headers?: Record<string, string>;
}

export interface GraphQLConfig {
  type: 'graphql';
  endpoint?: string;
  schemaUrl?: string;
  schemaContent?: string;
  headers?: Record<string, string>;
}

/** PostgreSQL connection parameters for API calls */
export interface PostgreSQLConnectionParams {
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  ssl?: boolean;
}

export interface PostgreSQLConfig {
  type: 'postgresql';
  /** Database host (e.g., 'localhost', 'db.example.com') */
  host: string;
  /** Database port (default: 5432) */
  port: number;
  /** Database name */
  database: string;
  /** Database username */
  username: string;
  /** Database password */
  password: string;
  /** Use SSL connection */
  ssl?: boolean;
  /** Selected tables to include in schema */
  selectedTables?: string[];
  /** Selected schemas to include */
  selectedSchemas?: string[];
}

export interface KognitosConfig {
  type: 'kognitos';
  organizationId: string;
  workspaceId: string;
  apiKey: string;
  selectedAutomations?: string[];
}

export interface KognitosInputSpec {
  name: string;
  type?: string;
  scalarType?: string;
  description?: string;
  required?: boolean;
  default?: unknown;
}

export interface KognitosAutomation {
  id: string;  // Extracted from resource path (last segment)
  name: string;  // Full resource path
  displayName?: string;  // Human-readable name
  description?: string;
  englishCode?: string;  // Natural language description of automation
  code?: string;  // The actual automation code
  inputSpecs?: KognitosInputSpec[];
  status: 'active' | 'inactive' | 'draft';
  version?: string;
  latestPublishedVersion?: string;
  createdAt: string;
  updatedAt: string;
  publishedAt?: string;
}

export interface CreateDataSourceData {
  projectId?: string; // Optional - omit for global data sources
  type: 'rest' | 'graphql' | 'postgresql' | 'kognitos';
  name: string;
  description?: string;
  config: RestConfig | GraphQLConfig | PostgreSQLConfig | KognitosConfig;
}

export interface UpdateDataSourceData {
  name?: string;
  description?: string;
  config?: RestConfig | GraphQLConfig | PostgreSQLConfig | KognitosConfig;
}

export interface Generation {
  id: string;
  projectId: string;
  version: number;
  prompt: string;
  dataSourceIds: string[];
  generatedCode: GeneratedCode;
  status: 'pending' | 'generating' | 'completed' | 'failed';
  createdAt: string;
}

export interface GeneratedCode {
  files: GeneratedFile[];
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
}

export interface GeneratedFile {
  path: string;
  content: string;
  type: 'component' | 'page' | 'layout' | 'lib' | 'config' | 'style';
}

export interface CreateGenerationData {
  projectId: string;
  prompt: string;
  // NOTE: dataSourceIds is NOT sent from the UI
  // Data sources are managed at the project level (project.selectedDataSources)
  // The backend fetches them directly from the project configuration
}

export interface Deployment {
  id: string;
  generationId: string;
  projectId: string;
  status: 'pending' | 'building' | 'ready' | 'error' | 'cancelled';
  url?: string;
  vercelProjectId?: string;
  vercelDeploymentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PreviewSession {
  id: string;
  generationId: string;
  port: number;
  status: 'starting' | 'running' | 'stopped' | 'error';
  url?: string;
}

// Chat Types
export type ChatMessageRole = 'user' | 'assistant' | 'system';
export type ChatMessageStatus = 'sending' | 'generating' | 'completed' | 'failed' | 'pending';

export interface ChatMessage {
  id: string;
  projectId: string;
  generationId?: string | null;
  role: ChatMessageRole;
  content: string;
  status: ChatMessageStatus;
  metadata?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface CreateChatMessageData {
  projectId: string;
  generationId?: string;
  role: ChatMessageRole;
  content: string;
  status?: ChatMessageStatus;
  metadata?: Record<string, unknown>;
}

// Chat API
export const chatApi = {
  list: (projectId: string, limit = 100, offset = 0) =>
    fetcher<{ messages: ChatMessage[] }>(
      `/api/chat?projectId=${projectId}&limit=${limit}&offset=${offset}`
    ),
  
  get: (id: string) => 
    fetcher<{ message: ChatMessage }>(`/api/chat/${id}`),
  
  create: (data: CreateChatMessageData) =>
    fetcher<{ message: ChatMessage }>('/api/chat', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  
  createBatch: (messages: CreateChatMessageData[]) =>
    fetcher<{ messages: ChatMessage[] }>('/api/chat/batch', {
      method: 'POST',
      body: JSON.stringify({ messages }),
    }),
  
  update: (id: string, data: Partial<CreateChatMessageData>) =>
    fetcher<{ message: ChatMessage }>(`/api/chat/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  
  delete: (id: string) =>
    fetcher<{ success: boolean }>(`/api/chat/${id}`, { method: 'DELETE' }),
  
  clearProject: (projectId: string) =>
    fetcher<{ success: boolean }>(`/api/chat/project/${projectId}`, { method: 'DELETE' }),
};
