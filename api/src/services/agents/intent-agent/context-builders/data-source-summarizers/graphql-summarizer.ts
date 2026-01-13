/**
 * GraphQL Data Source Summarizer
 */

import type { DataSource, GraphQLConfig } from '../../../../../types';
import type { DataSourceSummarizer } from './types';

export const graphqlSummarizer: DataSourceSummarizer = {
  type: 'graphql',
  
  summarize(ds: DataSource): string[] {
    const config = ds.config as GraphQLConfig;
    const types = ds.schema?.parsed?.types || [];
    
    const parts: string[] = [
      `Endpoint: ${config.endpoint || 'Not configured'}`,
    ];
    
    if (types.length > 0) {
      parts.push(`Types: ${types.length} defined`);
    }
    
    return parts;
  },
};
