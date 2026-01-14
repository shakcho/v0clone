import { Client } from 'pg';
import type { PostgreSQLConfig, DataSourceSchema, ParsedSchema, TableSchema, ColumnSchema, ForeignKeySchema } from '../../types';
import { buildPostgreSQLConnectionString } from '../../types';
import { logger } from '../../lib/logger';

const log = logger.child({ scope: 'postgresql-connector' });

/**
 * Build pg Client config from PostgreSQLConfig
 */
function buildClientConfig(config: PostgreSQLConfig) {
  return {
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.username,
    password: config.password,
    ssl: config.ssl ? { rejectUnauthorized: false } : false,
  };
}

export async function introspectPostgreSQL(config: PostgreSQLConfig): Promise<DataSourceSchema> {
  const client = new Client(buildClientConfig(config));

  try {
    await client.connect();

    // Get list of schemas to introspect
    const schemas = config.selectedSchemas?.length 
      ? config.selectedSchemas 
      : ['public'];

    const tables: TableSchema[] = [];

    for (const schemaName of schemas) {
      // Get tables in schema
      const tablesQuery = `
        SELECT table_name 
        FROM information_schema.tables 
        WHERE table_schema = $1 
          AND table_type = 'BASE TABLE'
        ORDER BY table_name
      `;
      
      const tablesResult = await client.query(tablesQuery, [schemaName]);
      const tableNames = tablesResult.rows.map((r) => r.table_name);

      // Filter by selected tables if specified
      const filteredTables = config.selectedTables?.length
        ? tableNames.filter((t) => config.selectedTables!.includes(t))
        : tableNames;

      for (const tableName of filteredTables) {
        const tableSchema = await introspectTable(client, schemaName, tableName);
        tables.push(tableSchema);
      }
    }

    const raw = generateRawSchema(tables);
    
    return {
      raw,
      parsed: { tables },
    };
  } finally {
    await client.end();
  }
}

async function introspectTable(client: Client, schemaName: string, tableName: string): Promise<TableSchema> {
  // Get columns
  const columnsQuery = `
    SELECT 
      c.column_name,
      c.data_type,
      c.is_nullable,
      c.column_default,
      c.udt_name,
      c.character_maximum_length,
      c.numeric_precision,
      c.numeric_scale
    FROM information_schema.columns c
    WHERE c.table_schema = $1 
      AND c.table_name = $2
    ORDER BY c.ordinal_position
  `;

  const columnsResult = await client.query(columnsQuery, [schemaName, tableName]);

  // Get primary key columns
  const pkQuery = `
    SELECT kcu.column_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu 
      ON tc.constraint_name = kcu.constraint_name
      AND tc.table_schema = kcu.table_schema
    WHERE tc.constraint_type = 'PRIMARY KEY'
      AND tc.table_schema = $1
      AND tc.table_name = $2
  `;

  const pkResult = await client.query(pkQuery, [schemaName, tableName]);
  const primaryKeyColumns = pkResult.rows.map((r) => r.column_name);

  // Get foreign keys
  const fkQuery = `
    SELECT
      kcu.column_name,
      ccu.table_name AS referenced_table,
      ccu.column_name AS referenced_column
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name
      AND tc.table_schema = kcu.table_schema
    JOIN information_schema.constraint_column_usage ccu
      ON ccu.constraint_name = tc.constraint_name
      AND ccu.table_schema = tc.table_schema
    WHERE tc.constraint_type = 'FOREIGN KEY'
      AND tc.table_schema = $1
      AND tc.table_name = $2
  `;

  const fkResult = await client.query(fkQuery, [schemaName, tableName]);
  const foreignKeyColumns = fkResult.rows.map((r) => r.column_name);

  const foreignKeys: ForeignKeySchema[] = fkResult.rows.map((r) => ({
    column: r.column_name,
    referencedTable: r.referenced_table,
    referencedColumn: r.referenced_column,
  }));

  // Build column schemas
  const columns: ColumnSchema[] = columnsResult.rows.map((row) => ({
    name: row.column_name,
    type: formatColumnType(row),
    nullable: row.is_nullable === 'YES',
    defaultValue: row.column_default,
    isPrimaryKey: primaryKeyColumns.includes(row.column_name),
    isForeignKey: foreignKeyColumns.includes(row.column_name),
  }));

  return {
    name: tableName,
    schema: schemaName,
    columns,
    primaryKey: primaryKeyColumns.length > 0 ? primaryKeyColumns : undefined,
    foreignKeys: foreignKeys.length > 0 ? foreignKeys : undefined,
  };
}

function formatColumnType(row: {
  data_type: string;
  udt_name: string;
  character_maximum_length?: number;
  numeric_precision?: number;
  numeric_scale?: number;
}): string {
  const { data_type, udt_name, character_maximum_length, numeric_precision, numeric_scale } = row;

  // Handle array types
  if (data_type === 'ARRAY') {
    return `${udt_name.replace(/^_/, '')}[]`;
  }

  // Handle character types with length
  if (character_maximum_length && ['character varying', 'character', 'varchar', 'char'].includes(data_type)) {
    return `${data_type}(${character_maximum_length})`;
  }

  // Handle numeric types with precision
  if (numeric_precision && ['numeric', 'decimal'].includes(data_type)) {
    return numeric_scale 
      ? `${data_type}(${numeric_precision},${numeric_scale})`
      : `${data_type}(${numeric_precision})`;
  }

  // Use udt_name for custom types
  if (data_type === 'USER-DEFINED') {
    return udt_name;
  }

  return data_type;
}

function generateRawSchema(tables: TableSchema[]): string {
  let sql = '-- PostgreSQL Schema\n\n';

  for (const table of tables) {
    sql += `-- Table: ${table.schema}.${table.name}\n`;
    sql += `CREATE TABLE ${table.schema}.${table.name} (\n`;

    const columnDefs = table.columns.map((col) => {
      let def = `  ${col.name} ${col.type}`;
      if (!col.nullable) def += ' NOT NULL';
      if (col.defaultValue) def += ` DEFAULT ${col.defaultValue}`;
      return def;
    });

    if (table.primaryKey && table.primaryKey.length > 0) {
      columnDefs.push(`  PRIMARY KEY (${table.primaryKey.join(', ')})`);
    }

    if (table.foreignKeys) {
      for (const fk of table.foreignKeys) {
        columnDefs.push(
          `  FOREIGN KEY (${fk.column}) REFERENCES ${fk.referencedTable}(${fk.referencedColumn})`
        );
      }
    }

    sql += columnDefs.join(',\n');
    sql += '\n);\n\n';
  }

  return sql;
}

export function generatePostgreSQLSchemaDescription(schema: DataSourceSchema): string {
  const { parsed } = schema;
  let description = '## PostgreSQL Database Schema\n\n';

  if (parsed.tables && parsed.tables.length > 0) {
    for (const table of parsed.tables) {
      description += `### Table: ${table.schema}.${table.name}\n\n`;
      description += '| Column | Type | Nullable | Key |\n';
      description += '|--------|------|----------|-----|\n';

      for (const col of table.columns) {
        const keyInfo = [];
        if (col.isPrimaryKey) keyInfo.push('PK');
        if (col.isForeignKey) keyInfo.push('FK');
        
        description += `| ${col.name} | ${col.type} | ${col.nullable ? 'Yes' : 'No'} | ${keyInfo.join(', ') || '-'} |\n`;
      }

      if (table.foreignKeys && table.foreignKeys.length > 0) {
        description += '\n**Foreign Keys:**\n';
        for (const fk of table.foreignKeys) {
          description += `- \`${fk.column}\` → \`${fk.referencedTable}.${fk.referencedColumn}\`\n`;
        }
      }

      description += '\n';
    }
  }

  return description;
}

/**
 * PostgreSQL connection params for validation/utility functions
 */
export interface PostgreSQLConnectionParams {
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  ssl?: boolean;
}

// Validate connection without full introspection
export async function validatePostgreSQLConnection(params: PostgreSQLConnectionParams): Promise<{ valid: boolean; error?: string }> {
  // Log sanitized connection info (hide password)
  log.info({ host: params.host, port: params.port, database: params.database, user: params.username }, 'Attempting connection');
  
  const client = new Client({
    host: params.host,
    port: params.port,
    database: params.database,
    user: params.username,
    password: params.password,
    ssl: params.ssl ? { rejectUnauthorized: false } : false,
  });

  try {
    await client.connect();
    await client.query('SELECT 1');
    log.info('Connection successful');
    return { valid: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown connection error';
    const errorCode = (error as { code?: string })?.code;
    log.error({ message: errorMessage, code: errorCode }, 'Connection failed');
    return { 
      valid: false, 
      error: errorMessage
    };
  } finally {
    await client.end().catch(() => {});
  }
}

// Get available schemas
export async function getAvailableSchemas(params: PostgreSQLConnectionParams): Promise<string[]> {
  const client = new Client({
    host: params.host,
    port: params.port,
    database: params.database,
    user: params.username,
    password: params.password,
    ssl: params.ssl ? { rejectUnauthorized: false } : false,
  });

  try {
    await client.connect();
    const result = await client.query(`
      SELECT schema_name 
      FROM information_schema.schemata 
      WHERE schema_name NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
      ORDER BY schema_name
    `);
    return result.rows.map((r) => r.schema_name);
  } finally {
    await client.end();
  }
}

// Get available tables in schemas
export async function getAvailableTables(
  params: PostgreSQLConnectionParams, 
  schemas: string[] = ['public']
): Promise<Array<{ schema: string; table: string }>> {
  const client = new Client({
    host: params.host,
    port: params.port,
    database: params.database,
    user: params.username,
    password: params.password,
    ssl: params.ssl ? { rejectUnauthorized: false } : false,
  });

  try {
    await client.connect();
    const result = await client.query(`
      SELECT table_schema, table_name 
      FROM information_schema.tables 
      WHERE table_schema = ANY($1)
        AND table_type = 'BASE TABLE'
      ORDER BY table_schema, table_name
    `, [schemas]);
    
    return result.rows.map((r) => ({ 
      schema: r.table_schema, 
      table: r.table_name 
    }));
  } finally {
    await client.end();
  }
}

