/**
 * PostgreSQL Data Source Summarizer
 */

import type { DataSource, PostgreSQLConfig } from '../../../../../types';
import type { DataSourceSummarizer } from './types';

const MAX_TABLES_TO_SHOW = 5;

export const postgresqlSummarizer: DataSourceSummarizer = {
  type: 'postgresql',
  
  summarize(ds: DataSource): string[] {
    const config = ds.config as PostgreSQLConfig;
    const tables = ds.schema?.parsed?.tables || [];
    
    // Build POSTGRES_URL for @vercel/postgres
    const sslParam = config.ssl ? '?sslmode=require' : '';
    const postgresUrl = `postgres://${config.username}:${config.password}@${config.host}:${config.port}/${config.database}${sslParam}`;
    
    // Include connection details so the LLM can generate correct .env.local
    const parts: string[] = [
      '## PostgreSQL Connection Details',
      '',
      'Use this value to generate the .env.local file:',
      '```',
      `POSTGRES_URL=${postgresUrl}`,
      '```',
      '',
      'NOTE: @vercel/postgres automatically reads POSTGRES_URL from environment.',
      '',
    ];
    
    if (tables.length === 0) {
      parts.push('Tables: None discovered yet');
      return parts;
    }
    
    parts.push(`## Database Schema (${tables.length} tables)\n`);
    
    for (const table of tables) {
      parts.push(`### ${table.schema}.${table.name}`);
      parts.push('| Column | Type | Nullable | Key |');
      parts.push('|--------|------|----------|-----|');
      
      for (const col of table.columns) {
        const key = col.isPrimaryKey ? 'PK' : col.isForeignKey ? 'FK' : '-';
        parts.push(`| ${col.name} | ${col.type} | ${col.nullable ? 'Yes' : 'No'} | ${key} |`);
      }
      
      if (table.foreignKeys?.length) {
        parts.push('\nForeign Keys:');
        for (const fk of table.foreignKeys) {
          parts.push(`  - ${fk.column} → ${fk.referencedTable}.${fk.referencedColumn}`);
        }
      }
      parts.push('');
    }
    
    return parts;
  },
};
