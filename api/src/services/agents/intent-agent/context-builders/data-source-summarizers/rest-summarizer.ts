/**
 * REST API Data Source Summarizer
 */

import type { DataSource, RestConfig } from '../../../../../types';
import type { DataSourceSummarizer } from './types';

const MAX_ENDPOINTS_TO_SHOW = 5;

export const restSummarizer: DataSourceSummarizer = {
  type: 'rest',
  
  summarize(ds: DataSource): string[] {
    const config = ds.config as RestConfig;
    const endpoints = ds.schema?.parsed?.endpoints || [];
    const baseUrl = ds.schema?.parsed?.baseUrl || config.baseUrl || 'Not configured';
    
    const parts: string[] = [`Base URL: ${baseUrl}`];
    
    if (endpoints.length === 0) {
      return parts;
    }
    
    parts.push(`Endpoints: ${endpoints.length} available`);
    
    const sampleEndpoints = endpoints.slice(0, MAX_ENDPOINTS_TO_SHOW);
    for (const ep of sampleEndpoints) {
      const summary = ep.summary ? `: ${ep.summary}` : '';
      parts.push(`  - ${ep.method.toUpperCase()} ${ep.path}${summary}`);
    }
    
    if (endpoints.length > MAX_ENDPOINTS_TO_SHOW) {
      parts.push(`  ... and ${endpoints.length - MAX_ENDPOINTS_TO_SHOW} more endpoints`);
    }
    
    return parts;
  },
};
