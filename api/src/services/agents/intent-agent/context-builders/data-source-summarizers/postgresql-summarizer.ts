/**
 * PostgreSQL Data Source Summarizer
 */

import type { DataSource } from '../../../../../types';
import type { DataSourceSummarizer } from './types';

const MAX_TABLES_TO_SHOW = 5;

export const postgresqlSummarizer: DataSourceSummarizer = {
  type: 'postgresql',
  
  summarize(ds: DataSource): string[] {
    const tables = ds.schema?.parsed?.tables || [];
    
    const parts: string[] = ['Connection: PostgreSQL database'];
    
    if (tables.length === 0) {
      return parts;
    }
    
    parts.push(`Tables: ${tables.length} available`);
    
    const sampleTables = tables.slice(0, MAX_TABLES_TO_SHOW);
    for (const table of sampleTables) {
      parts.push(`  - ${table.schema}.${table.name} (${table.columns.length} columns)`);
    }
    
    if (tables.length > MAX_TABLES_TO_SHOW) {
      parts.push(`  ... and ${tables.length - MAX_TABLES_TO_SHOW} more tables`);
    }
    
    return parts;
  },
};
