// Data Source Types
export type DataSourceType = 'rest' | 'graphql' | 'postgresql' | 'kognitos';

export interface DataSource {
  id: string;
  projectId?: string | null; // Optional - null means global/shared data source
  type: DataSourceType;
  name: string;
  description?: string;
  config: RestConfig | GraphQLConfig | PostgreSQLConfig | KognitosConfig;
  schema?: DataSourceSchema;
  /** Validation state for this data source */
  validation?: DataSourceValidation;
  /** User-provided values for dynamic parameters */
  parameterValues?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

/**
 * Validation state for a data source
 */
export interface DataSourceValidation {
  /** Whether the data source is valid for code generation */
  isValid: boolean;
  /** Whether we can proceed with generation (blockers present) */
  canProceed: boolean;
  /** Issues that block code generation */
  blockers: DataSourceValidationIssue[];
  /** Issues that are warnings but don't block */
  warnings: DataSourceValidationIssue[];
  /** Dynamic parameters detected in URLs */
  dynamicParameters: DataSourceDynamicParam[];
  /** When validation was last performed */
  validatedAt: string;
}

export interface DataSourceValidationIssue {
  type: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
  field?: string;
  userQuestion?: string;
}

export interface DataSourceDynamicParam {
  name: string;
  location: 'baseUrl' | 'endpoint';
  endpointPath?: string;
  required: boolean;
  userQuestion: string;
  currentValue?: string;
}

// REST API Configuration - simplified, backend auto-detects
export interface RestConfig {
  type: 'rest';
  // Any URL - backend auto-detects if it's OpenAPI spec or base URL
  specUrl?: string;
  // Direct spec content (JSON)
  specContent?: string;
  // Base URL (optional, extracted from spec if not provided)
  baseUrl?: string;
  // Documentation URL (for AI context)
  docsUrl?: string;
  // Optional auth headers
  headers?: Record<string, string>;
}

export interface GraphQLConfig {
  type: 'graphql';
  endpoint?: string;
  schemaUrl?: string;
  schemaContent?: string; // SDL schema
  headers?: Record<string, string>;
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
  /** Use SSL connection (default: false for localhost) */
  ssl?: boolean;
  /** Selected tables to include in schema (empty = all) */
  selectedTables?: string[];
  /** Selected schemas to include (default: ['public']) */
  selectedSchemas?: string[];
}

/**
 * Build a PostgreSQL connection string from config
 */
export function buildPostgreSQLConnectionString(config: PostgreSQLConfig): string {
  const { host, port, database, username, password, ssl } = config;
  const sslParam = ssl ? '?sslmode=require' : '';
  return `postgresql://${encodeURIComponent(username)}:${encodeURIComponent(password)}@${host}:${port}/${database}${sslParam}`;
}

// Kognitos Configuration
export interface KognitosConfig {
  type: 'kognitos';
  organizationId: string;
  workspaceId: string;
  apiKey: string;
  /** Optional: filter to specific automation IDs */
  selectedAutomations?: string[];
}

// Kognitos Schema Types
export interface KognitosInputSpec {
  name: string;
  type?: string;  // Simplified type for display (e.g., "file", "string", "number")
  scalarType?: string;  // Raw scalar type from API (e.g., "VALUE_SCALAR_TYPE_FILE")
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

export interface KognitosRun {
  id: string;
  automationId: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  startedAt: string;
  completedAt?: string;
  error?: string;
  inputs?: Record<string, unknown>;
  outputs?: Record<string, unknown>;
}

export interface KognitosParsedSchema {
  organizationId: string;
  workspaceId: string;
  automations: KognitosAutomation[];
  /** Base URL for the Kognitos API */
  baseUrl: string;
}

// Schema representations
export interface DataSourceSchema {
  raw: string;
  parsed: ParsedSchema;
}

export interface ParsedSchema {
  // API base URL - CRITICAL for code generation
  baseUrl?: string;
  // API title/name from spec
  apiTitle?: string;
  // API version from spec
  apiVersion?: string;
  // Database tables (PostgreSQL)
  tables?: TableSchema[];
  // REST API endpoints
  endpoints?: EndpointSchema[];
  // Type definitions
  types?: TypeSchema[];
  // Dynamic parameters detected in URLs that need user input
  dynamicParameters?: DataSourceDynamicParam[];
  // Whether there are unresolved dynamic parameters
  hasUnresolvedParams?: boolean;
  // Kognitos-specific fields
  kognitos?: KognitosParsedSchema;
}

export interface TableSchema {
  name: string;
  schema: string;
  columns: ColumnSchema[];
  primaryKey?: string[];
  foreignKeys?: ForeignKeySchema[];
}

export interface ColumnSchema {
  name: string;
  type: string;
  nullable: boolean;
  defaultValue?: string;
  isPrimaryKey: boolean;
  isForeignKey: boolean;
}

export interface ForeignKeySchema {
  column: string;
  referencedTable: string;
  referencedColumn: string;
}

export interface EndpointSchema {
  path: string;
  method: string;
  summary?: string;
  description?: string;
  parameters?: ParameterSchema[];
  requestBody?: TypeSchema;
  responses?: Record<string, TypeSchema>;
}

export interface ParameterSchema {
  name: string;
  in: 'query' | 'path' | 'header' | 'cookie';
  required: boolean;
  type: string;
  description?: string;
}

export interface TypeSchema {
  name: string;
  type: 'object' | 'array' | 'string' | 'number' | 'boolean' | 'enum';
  properties?: Record<string, PropertySchema>;
  items?: TypeSchema;
  enumValues?: string[];
}

export interface PropertySchema {
  type: string;
  nullable: boolean;
  description?: string;
  format?: string;
}

// Project Types
export interface Project {
  id: string;
  name: string;
  description?: string;
  designSystem: DesignSystem;
  selectedDataSources: string[];
  createdAt: string;
  updatedAt: string;
}

export type DesignSystem = 'shadcn' | 'custom';

export interface DesignSystemConfig {
  type: DesignSystem;
  customConfig?: {
    componentLibrary?: string;
    cssFramework?: string;
    theme?: Record<string, unknown>;
  };
}

// Generation Types
export interface Generation {
  id: string;
  projectId: string;
  version: number;
  prompt: string;
  dataSourceIds: string[];
  generatedCode: GeneratedCode;
  status: GenerationStatus;
  createdAt: string;
}

export type GenerationStatus = 'pending' | 'generating' | 'completed' | 'failed';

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

// Deployment Types
export interface Deployment {
  id: string;
  generationId: string;
  projectId: string;
  status: DeploymentStatus;
  url?: string;
  vercelProjectId?: string;
  vercelDeploymentId?: string;
  createdAt: string;
  updatedAt: string;
}

export type DeploymentStatus = 'pending' | 'building' | 'ready' | 'error' | 'cancelled';

// API Request/Response Types
export interface CreateDataSourceRequest {
  projectId?: string; // Optional - omit for global data sources
  type: DataSourceType;
  name: string;
  description?: string;
  config: RestConfig | GraphQLConfig | PostgreSQLConfig | KognitosConfig;
}

export interface UpdateDataSourceRequest {
  name?: string;
  description?: string;
  config?: RestConfig | GraphQLConfig | PostgreSQLConfig | KognitosConfig;
}

export interface LinkDataSourceRequest {
  projectId: string;
  dataSourceId: string;
}

export interface GenerateRequest {
  projectId: string;
  prompt: string;
  dataSourceIds: string[];
}

export interface DeployRequest {
  generationId: string;
  vercelToken?: string;
}

// Preview Types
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

export interface CreateChatMessageRequest {
  projectId: string;
  generationId?: string;
  role: ChatMessageRole;
  content: string;
  status?: ChatMessageStatus;
  metadata?: Record<string, unknown>;
}

export interface UpdateChatMessageRequest {
  content?: string;
  status?: ChatMessageStatus;
  generationId?: string;
  metadata?: Record<string, unknown>;
}

// ============================================================================
// Incremental Generation Types
// ============================================================================

/**
 * File operation type - determines what action to take on a file
 */
export type FileOperation = 'create' | 'update' | 'keep' | 'delete';

/**
 * A file entry in the generation manifest
 */
export interface FileManifestEntry {
  path: string;
  description: string;
  exports: string[];  // Named exports from the file
  imports: string[];  // What this file imports (for dependency tracking)
  type: GeneratedFile['type'];
  size: number;       // Character count (for context budget)
}

/**
 * File manifest - lightweight description of existing codebase
 */
export interface FileManifest {
  files: FileManifestEntry[];
  summary: string;  // Brief description of the app
  totalFiles: number;
  totalSize: number;
}

/**
 * File plan with operation type for incremental updates
 */
export interface IncrementalFilePlan {
  path: string;
  type: GeneratedFile['type'];
  description: string;
  operation: FileOperation;  // What to do with this file
  reason?: string;           // Why this operation is needed
}

/**
 * Enhanced generation plan supporting incremental updates
 */
export interface IncrementalGenerationPlan {
  summary: string;
  isIncremental: boolean;  // true if updating existing code
  filesToCreate: IncrementalFilePlan[];
  filesToUpdate: IncrementalFilePlan[];
  filesToKeep: string[];   // Just paths - these stay unchanged
  filesToDelete?: string[];
  dependencies: Record<string, string>;
}

/**
 * Conversation state - tracks app context across messages
 */
export interface ConversationState {
  // What the app does
  appDescription: string;
  
  // Files that exist with their purpose
  fileManifest: FileManifest;
  
  // Key design decisions made during conversation
  designDecisions: string[];
  
  // Data sources being used
  activeDataSourceIds: string[];
  
  // Features implemented
  implementedFeatures: string[];
  
  // Errors that were fixed (to avoid repeating)
  fixedErrors: string[];
  
  // Last updated timestamp
  updatedAt: string;
}

/**
 * Chat summary for context optimization
 */
export interface ChatSummary {
  // Range of message IDs this summary covers
  fromMessageId: string;
  toMessageId: string;
  
  // Summarized content
  summary: string;
  
  // Key decisions and changes
  keyPoints: string[];
  
  // Number of messages summarized
  messageCount: number;
  
  // Created timestamp
  createdAt: string;
}
