/**
 * Data Source Summarizers
 * 
 * Summarizes data sources for the intent agent context.
 * Uses the strategy pattern - each data source type has its own summarizer.
 */

import type { DataSource } from '../../../../../types';
import type { DataSourceSummarizer, SummarizerRegistry } from './types';
import { restSummarizer } from './rest-summarizer';
import { kognitosSummarizer } from './kognitos-summarizer';
import { postgresqlSummarizer } from './postgresql-summarizer';
import { graphqlSummarizer } from './graphql-summarizer';

/**
 * Registry of all data source summarizers
 * Add new summarizers here as new data source types are supported
 */
const summarizers: SummarizerRegistry = {
  rest: restSummarizer,
  kognitos: kognitosSummarizer,
  postgresql: postgresqlSummarizer,
  graphql: graphqlSummarizer,
};

/**
 * Build a comprehensive summary of all data sources
 */
export function buildDataSourcesSummary(dataSources: DataSource[]): string {
  if (!dataSources?.length) {
    return 'No data sources configured.';
  }
  
  const parts: string[] = [`${dataSources.length} data source(s) available:`];
  
  for (const ds of dataSources) {
    parts.push(...summarizeDataSource(ds));
  }
  
  return parts.join('\n');
}

/**
 * Summarize a single data source using the appropriate summarizer
 */
function summarizeDataSource(ds: DataSource): string[] {
  const parts: string[] = [`\n### ${ds.name} (${ds.type.toUpperCase()})`];
  
  if (ds.description) {
    parts.push(`Description: ${ds.description}`);
  }
  
  const summarizer = summarizers[ds.type];
  if (summarizer) {
    parts.push(...summarizer.summarize(ds));
  } else {
    parts.push(`Type: ${ds.type} (no summarizer available)`);
  }
  
  return parts;
}

// Export individual summarizers for testing
export { restSummarizer } from './rest-summarizer';
export { kognitosSummarizer } from './kognitos-summarizer';
export { postgresqlSummarizer } from './postgresql-summarizer';
export { graphqlSummarizer } from './graphql-summarizer';
export type { DataSourceSummarizer, SummarizerRegistry } from './types';
