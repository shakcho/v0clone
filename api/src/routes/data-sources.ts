import { Hono } from 'hono';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { supabase } from '../db/client';
import { logger } from '../lib/logger';
import { 
  introspectDataSource, 
  validatePostgreSQLConnection,
  getAvailableSchemas,
  getAvailableTables,
  validateKognitosConnection,
  getAvailableAutomations
} from '../services/connectors';
import { validateDataSource } from '../services/validation';
import type { DataSource, DataSourceType, RestConfig, GraphQLConfig, PostgreSQLConfig, KognitosConfig } from '../types';

const log = logger.child({ scope: 'data-sources-route' });

const dataSources = new Hono();

// Validation schemas - simplified, backend auto-detects URL type

const restConfigSchema = z.object({
  type: z.literal('rest'),
  // Any URL - backend auto-detects if it's OpenAPI spec or base URL
  specUrl: z.string().optional(),
  // Direct spec content (JSON)
  specContent: z.string().optional(),
  // Base URL (optional)
  baseUrl: z.string().optional(),
  // Documentation URL
  docsUrl: z.string().optional(),
  // Optional auth headers
  headers: z.record(z.string(), z.string()).optional(),
});

const graphqlConfigSchema = z.object({
  type: z.literal('graphql'),
  endpoint: z.string().url().optional(),
  schemaUrl: z.string().url().optional(),
  schemaContent: z.string().optional(),
  headers: z.record(z.string(), z.string()).optional(),
});

const postgresqlConfigSchema = z.object({
  type: z.literal('postgresql'),
  host: z.string().min(1, 'Host is required'),
  port: z.number().int().min(1).max(65535).default(5432),
  database: z.string().min(1, 'Database name is required'),
  username: z.string().min(1, 'Username is required'),
  password: z.string(), // Can be empty for some setups
  ssl: z.boolean().optional().default(false),
  selectedTables: z.array(z.string()).optional(),
  selectedSchemas: z.array(z.string()).optional(),
});

const kognitosConfigSchema = z.object({
  type: z.literal('kognitos'),
  organizationId: z.string().min(1, 'Organization ID is required'),
  workspaceId: z.string().min(1, 'Workspace ID is required'),
  apiKey: z.string().min(1, 'API Key is required'),
  selectedAutomations: z.array(z.string()).optional(),
});

const createDataSourceSchema = z.object({
  projectId: z.string().uuid().optional(), // Optional - null for global data sources
  type: z.enum(['rest', 'graphql', 'postgresql', 'kognitos']),
  name: z.string().min(1).max(255),
  description: z.string().optional(),
  config: z.union([restConfigSchema, graphqlConfigSchema, postgresqlConfigSchema, kognitosConfigSchema]),
});

const updateDataSourceSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().optional(),
  config: z.union([restConfigSchema, graphqlConfigSchema, postgresqlConfigSchema, kognitosConfigSchema]).optional(),
});

// Helper function to format database row to DataSource type
function formatDataSource(row: Record<string, unknown>): DataSource {
  const schema = row.schema_raw ? {
    raw: row.schema_raw as string,
    parsed: row.schema_parsed as NonNullable<DataSource['schema']>['parsed'],
  } : undefined;
  
  return {
    id: String(row.id),
    projectId: row.project_id ? String(row.project_id) : null,
    type: row.type as DataSourceType,
    name: String(row.name),
    description: row.description ? String(row.description) : undefined,
    config: row.config as RestConfig | GraphQLConfig | PostgreSQLConfig | KognitosConfig,
    schema,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

// List all data sources (optionally filtered by project)
dataSources.get('/', async (c) => {
  const projectId = c.req.query('projectId');
  const includeGlobal = c.req.query('includeGlobal') === 'true';

  let query = supabase.from('data_sources').select('*');
  
  if (projectId) {
    if (includeGlobal) {
      // Get data sources for this project OR global data sources
      query = query.or(`project_id.eq.${projectId},project_id.is.null`);
    } else {
      query = query.eq('project_id', projectId);
    }
  }

  const result = await query.order('created_at', { ascending: false });

  if (result.error) {
    log.error({ err: result.error }, 'Database error');
    return c.json({ error: result.error.message || 'Database error' }, 500);
  }

  const data = result.data as Record<string, unknown>[] | null;
  if (!data) {
    return c.json({ dataSources: [] }, 200);
  }

  const sources = data.map(formatDataSource);
  return c.json({ dataSources: sources }, 200);
});

// Get single data source
dataSources.get('/:id', async (c) => {
  const id = c.req.param('id');

  const result = await supabase
    .from('data_sources')
    .select('*')
    .eq('id', id)
    .single();

  if (result.error) {
    if (result.error.code === 'PGRST116') {
      return c.json({ error: 'Data source not found' }, 404);
    }
    log.error({ err: result.error }, 'Database error');
    return c.json({ error: result.error.message || 'Database error' }, 500);
  }

  if (!result.data) {
    return c.json({ error: 'Data source not found' }, 404);
  }

  return c.json({ dataSource: formatDataSource(result.data as Record<string, unknown>) }, 200);
});

// Create data source (with optional projectId for global data sources)
dataSources.post('/', zValidator('json', createDataSourceSchema), async (c) => {
  const body = c.req.valid('json');

  // Validate config type matches data source type
  if (body.config.type !== body.type) {
    return c.json({ error: 'Config type must match data source type' }, 400);
  }

  // Insert into database
  const result = await supabase
    .from('data_sources')
    .insert({
      project_id: body.projectId || null, // null for global data sources
      type: body.type,
      name: body.name,
      description: body.description || null,
      config: body.config,
    })
    .select()
    .single();

  if (result.error) {
    log.error({ err: result.error }, 'Database error');
    return c.json({ error: result.error.message || 'Database error' }, 500);
  }

  if (!result.data) {
    return c.json({ error: 'Failed to create data source' }, 500);
  }

  return c.json({ dataSource: formatDataSource(result.data as Record<string, unknown>) }, 201);
});

// Update data source
dataSources.patch('/:id', zValidator('json', updateDataSourceSchema), async (c) => {
  const id = c.req.param('id');
  const body = c.req.valid('json');

  // Build update object
  const updateData: Record<string, unknown> = {};
  if (body.name !== undefined) updateData.name = body.name;
  if (body.description !== undefined) updateData.description = body.description;
  if (body.config !== undefined) updateData.config = body.config;

  if (Object.keys(updateData).length === 0) {
    return c.json({ error: 'No fields to update' }, 400);
  }

  const result = await supabase
    .from('data_sources')
    .update(updateData)
    .eq('id', id)
    .select()
    .single();

  if (result.error) {
    if (result.error.code === 'PGRST116') {
      return c.json({ error: 'Data source not found' }, 404);
    }
    log.error({ err: result.error }, 'Database error');
    return c.json({ error: result.error.message || 'Database error' }, 500);
  }

  if (!result.data) {
    return c.json({ error: 'Failed to update data source' }, 500);
  }

  return c.json({ dataSource: formatDataSource(result.data as Record<string, unknown>) }, 200);
});

// Introspect/refresh data source schema
dataSources.post('/:id/introspect', async (c) => {
  const id = c.req.param('id');

  // Get data source
  const dsResult = await supabase
    .from('data_sources')
    .select('*')
    .eq('id', id)
    .single();

  if (dsResult.error) {
    if (dsResult.error.code === 'PGRST116') {
      return c.json({ error: 'Data source not found' }, 404);
    }
    log.error({ err: dsResult.error }, 'Database error');
    return c.json({ error: dsResult.error.message || 'Database error' }, 500);
  }

  if (!dsResult.data) {
    return c.json({ error: 'Data source not found' }, 404);
  }

  const dataSource = formatDataSource(dsResult.data as Record<string, unknown>);

  try {
    // Introspect the data source
    const schema = await introspectDataSource(dataSource);

    // Update the data source with the schema
    const updateResult = await supabase
      .from('data_sources')
      .update({
        schema_raw: schema.raw,
        schema_parsed: schema.parsed,
      })
      .eq('id', id)
      .select()
      .single();

    if (updateResult.error) {
      log.error({ err: updateResult.error }, 'Database error');
      return c.json({ error: updateResult.error.message || 'Database error' }, 500);
    }

    if (!updateResult.data) {
      return c.json({ error: 'Failed to update data source' }, 500);
    }

    const updatedDataSource = formatDataSource(updateResult.data as Record<string, unknown>);

    // Run validation to check for issues like dynamic parameters
    const validationResult = await validateDataSource(updatedDataSource);

    // Return both the data source and any validation issues
    const response: Record<string, unknown> = { 
      dataSource: updatedDataSource,
    };

    // If there are blocking issues, include them prominently
    if (!validationResult.canProceed) {
      response.validation = {
        canProceed: false,
        blockers: validationResult.blockers,
        message: 'This data source requires additional configuration before it can be used for code generation.',
        questionsForUser: validationResult.dynamicParameters
          .filter(p => p.location === 'baseUrl' && !p.currentValue)
          .map(p => ({
            parameter: p.name,
            question: p.userQuestion,
          })),
      };
      log.info({ dataSource: dataSource.name, blockers: validationResult.blockers.map(b => b.message) }, 'Data source has blocking issues');
    } else if (validationResult.warnings.length > 0) {
      response.validation = {
        canProceed: true,
        warnings: validationResult.warnings,
      };
    }

    // Log dynamic parameters for debugging
    if (validationResult.dynamicParameters.length > 0) {
      log.debug({
        dataSource: dataSource.name,
        dynamicParameters: validationResult.dynamicParameters.map(p => ({
          name: p.name,
          location: p.location,
          question: p.userQuestion,
        })),
      }, 'Data source has dynamic parameters');
    }

    return c.json(response, 200);
  } catch (error) {
    return c.json({ 
      error: `Failed to introspect data source: ${error instanceof Error ? error.message : 'Unknown error'}` 
    }, 400);
  }
});

// Delete data source
dataSources.delete('/:id', async (c) => {
  const id = c.req.param('id');

  const result = await supabase
    .from('data_sources')
    .delete()
    .eq('id', id);

  if (result.error) {
    log.error({ err: result.error }, 'Database error');
    return c.json({ error: result.error.message || 'Database error' }, 500);
  }

  return c.json({ success: true }, 200);
});

// Link a data source to a project (for the junction table)
dataSources.post('/link', zValidator('json', z.object({
  projectId: z.string().uuid(),
  dataSourceId: z.string().uuid(),
})), async (c) => {
  const { projectId, dataSourceId } = c.req.valid('json');

  // Check if data source exists
  const dsCheck = await supabase
    .from('data_sources')
    .select('id')
    .eq('id', dataSourceId)
    .single();

  if (dsCheck.error || !dsCheck.data) {
    return c.json({ error: 'Data source not found' }, 404);
  }

  // Insert link
  const result = await supabase
    .from('project_data_sources')
    .insert({ project_id: projectId, data_source_id: dataSourceId })
    .select()
    .single();

  if (result.error) {
    if (result.error.code === '23505') { // Unique violation
      return c.json({ error: 'Data source already linked to this project' }, 409);
    }
    log.error({ err: result.error }, 'Database error');
    return c.json({ error: result.error.message || 'Database error' }, 500);
  }

  return c.json({ success: true }, 201);
});

// Unlink a data source from a project
dataSources.delete('/link/:projectId/:dataSourceId', async (c) => {
  const projectId = c.req.param('projectId');
  const dataSourceId = c.req.param('dataSourceId');

  const result = await supabase
    .from('project_data_sources')
    .delete()
    .eq('project_id', projectId)
    .eq('data_source_id', dataSourceId);

  if (result.error) {
    log.error({ err: result.error }, 'Database error');
    return c.json({ error: result.error.message || 'Database error' }, 500);
  }

  return c.json({ success: true }, 200);
});

// Get data sources linked to a project (via junction table)
dataSources.get('/linked/:projectId', async (c) => {
  const projectId = c.req.param('projectId');

  // Get linked data source IDs
  const linkResult = await supabase
    .from('project_data_sources')
    .select('data_source_id')
    .eq('project_id', projectId);

  if (linkResult.error) {
    log.error({ err: linkResult.error }, 'Database error');
    return c.json({ error: linkResult.error.message || 'Database error' }, 500);
  }

  const linkedIds = (linkResult.data || []).map(row => row.data_source_id);

  if (linkedIds.length === 0) {
    return c.json({ dataSources: [] }, 200);
  }

  // Get the actual data sources
  const dsResult = await supabase
    .from('data_sources')
    .select('*')
    .in('id', linkedIds);

  if (dsResult.error) {
    log.error({ err: dsResult.error }, 'Database error');
    return c.json({ error: dsResult.error.message || 'Database error' }, 500);
  }

  const sources = (dsResult.data as Record<string, unknown>[] || []).map(formatDataSource);
  return c.json({ dataSources: sources }, 200);
});

// PostgreSQL-specific endpoints

// Validation schema for PostgreSQL connection params
const postgresqlConnectionParamsSchema = z.object({
  host: z.string().min(1, 'Host is required'),
  port: z.number().int().min(1).max(65535).default(5432),
  database: z.string().min(1, 'Database name is required'),
  username: z.string().min(1, 'Username is required'),
  password: z.string(),
  ssl: z.boolean().optional().default(false),
});

// Validate PostgreSQL connection
dataSources.post('/postgresql/validate', zValidator('json', postgresqlConnectionParamsSchema), async (c) => {
  const params = c.req.valid('json');

  const result = await validatePostgreSQLConnection(params);
  return c.json(result, 200);
});

// Get available schemas
dataSources.post('/postgresql/schemas', zValidator('json', postgresqlConnectionParamsSchema), async (c) => {
  const params = c.req.valid('json');

  try {
    const schemas = await getAvailableSchemas(params);
    return c.json({ schemas }, 200);
  } catch (error) {
    return c.json({ 
      error: `Failed to get schemas: ${error instanceof Error ? error.message : 'Unknown error'}` 
    }, 400);
  }
});

// Get available tables
dataSources.post('/postgresql/tables', zValidator('json', postgresqlConnectionParamsSchema.extend({
  schemas: z.array(z.string()).optional(),
})), async (c) => {
  const { schemas, ...params } = c.req.valid('json');

  try {
    const tables = await getAvailableTables(params, schemas);
    return c.json({ tables }, 200);
  } catch (error) {
    return c.json({ 
      error: `Failed to get tables: ${error instanceof Error ? error.message : 'Unknown error'}` 
    }, 400);
  }
});

// ============================================================================
// Kognitos-specific endpoints
// ============================================================================

// Validate Kognitos connection
dataSources.post('/kognitos/validate', zValidator('json', z.object({
  organizationId: z.string().min(1),
  workspaceId: z.string().min(1),
  apiKey: z.string().min(1),
})), async (c) => {
  const { organizationId, workspaceId, apiKey } = c.req.valid('json');

  const result = await validateKognitosConnection({
    type: 'kognitos',
    organizationId,
    workspaceId,
    apiKey,
  });
  return c.json(result, 200);
});

// Get available automations from Kognitos
dataSources.post('/kognitos/automations', zValidator('json', z.object({
  organizationId: z.string().min(1),
  workspaceId: z.string().min(1),
  apiKey: z.string().min(1),
})), async (c) => {
  const { organizationId, workspaceId, apiKey } = c.req.valid('json');

  try {
    const automations = await getAvailableAutomations({
      type: 'kognitos',
      organizationId,
      workspaceId,
      apiKey,
    });
    return c.json({ automations }, 200);
  } catch (error) {
    return c.json({ 
      error: `Failed to get automations: ${error instanceof Error ? error.message : 'Unknown error'}` 
    }, 400);
  }
});

// ============================================================================
// PostgreSQL sync endpoint
// ============================================================================

// Sync PostgreSQL tables - update selected schemas/tables and re-introspect
dataSources.post('/:id/sync-tables', zValidator('json', z.object({
  selectedSchemas: z.array(z.string()).optional(),
  selectedTables: z.array(z.string()).optional(),
})), async (c) => {
  const id = c.req.param('id');
  const { selectedSchemas, selectedTables } = c.req.valid('json');

  // Get the existing data source
  const dsResult = await supabase
    .from('data_sources')
    .select('*')
    .eq('id', id)
    .single();

  if (dsResult.error || !dsResult.data) {
    return c.json({ error: 'Data source not found' }, 404);
  }

  const dataSource = formatDataSource(dsResult.data as Record<string, unknown>);

  if (dataSource.type !== 'postgresql') {
    return c.json({ error: 'This endpoint is only for PostgreSQL data sources' }, 400);
  }

  const config = dataSource.config as PostgreSQLConfig;

  try {
    // Update the config with selected schemas/tables
    const updatedConfig: PostgreSQLConfig = {
      ...config,
      selectedSchemas: selectedSchemas || config.selectedSchemas,
      selectedTables: selectedTables || config.selectedTables,
    };

    // Update the config first
    await supabase
      .from('data_sources')
      .update({ config: updatedConfig })
      .eq('id', id);

    // Re-introspect with the updated config
    const schema = await introspectDataSource({
      ...dataSource,
      config: updatedConfig,
    });

    // Update the schema
    const updateResult = await supabase
      .from('data_sources')
      .update({
        config: updatedConfig,
        schema_raw: schema.raw,
        schema_parsed: schema.parsed,
      })
      .eq('id', id)
      .select()
      .single();

    if (updateResult.error || !updateResult.data) {
      return c.json({ error: 'Failed to update data source' }, 500);
    }

    return c.json({ 
      dataSource: formatDataSource(updateResult.data as Record<string, unknown>) 
    }, 200);
  } catch (error) {
    return c.json({ 
      error: `Failed to sync tables: ${error instanceof Error ? error.message : 'Unknown error'}` 
    }, 400);
  }
});

// Sync Kognitos automations - refresh and update selected automations
dataSources.post('/:id/sync-automations', zValidator('json', z.object({
  selectedAutomationIds: z.array(z.string()),
})), async (c) => {
  const id = c.req.param('id');
  const { selectedAutomationIds } = c.req.valid('json');

  // Get the existing data source
  const dsResult = await supabase
    .from('data_sources')
    .select('*')
    .eq('id', id)
    .single();

  if (dsResult.error || !dsResult.data) {
    return c.json({ error: 'Data source not found' }, 404);
  }

  const dataSource = formatDataSource(dsResult.data as Record<string, unknown>);

  if (dataSource.type !== 'kognitos') {
    return c.json({ error: 'This endpoint is only for Kognitos data sources' }, 400);
  }

  const config = dataSource.config as KognitosConfig;

  try {
    // Update the config with selected automation IDs
    const updatedConfig: KognitosConfig = {
      ...config,
      selectedAutomations: selectedAutomationIds,
    };

    // Update the config first
    await supabase
      .from('data_sources')
      .update({ config: updatedConfig })
      .eq('id', id);

    // Re-introspect with the updated config
    const schema = await introspectDataSource({
      ...dataSource,
      config: updatedConfig,
    });

    // Update the schema
    const updateResult = await supabase
      .from('data_sources')
      .update({
        config: updatedConfig,
        schema_raw: schema.raw,
        schema_parsed: schema.parsed,
      })
      .eq('id', id)
      .select()
      .single();

    if (updateResult.error || !updateResult.data) {
      return c.json({ error: 'Failed to update data source' }, 500);
    }

    return c.json({ 
      dataSource: formatDataSource(updateResult.data as Record<string, unknown>) 
    }, 200);
  } catch (error) {
    return c.json({ 
      error: `Failed to sync automations: ${error instanceof Error ? error.message : 'Unknown error'}` 
    }, 400);
  }
});

export default dataSources;
