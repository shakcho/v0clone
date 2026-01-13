/**
 * Data Source Utilities
 * 
 * Utilities for categorizing and analyzing data sources.
 */

import type { DataSource } from '../../../types';
import type { CategorizedDataSources } from './types';
import { logger } from '../../../lib/logger';

// Create data source logger
const log = logger.child({ scope: 'data-sources' });

/**
 * Categorize data sources by type
 */
export function categorizeDataSources(dataSources: DataSource[]): CategorizedDataSources {
  return {
    rest: dataSources.filter(ds => ds.type === 'rest'),
    kognitos: dataSources.filter(ds => ds.type === 'kognitos'),
    postgresql: dataSources.filter(ds => ds.type === 'postgresql'),
    graphql: dataSources.filter(ds => ds.type === 'graphql'),
  };
}

/**
 * Log data source categories for debugging
 */
export function logDataSourceCategories(categories: CategorizedDataSources): void {
  log.debug({
    total: getTotalCount(categories),
    rest: categories.rest.length,
    kognitos: categories.kognitos.length,
    postgresql: categories.postgresql.length,
    graphql: categories.graphql.length,
  }, 'Data sources categorized');
}

/**
 * Get total count of data sources
 */
function getTotalCount(categories: CategorizedDataSources): number {
  return (
    categories.rest.length +
    categories.kognitos.length +
    categories.postgresql.length +
    categories.graphql.length
  );
}

/**
 * Build a description of non-REST data source types
 */
export function describeNonRestTypes(categories: CategorizedDataSources): string {
  const types: string[] = [];
  
  if (categories.kognitos.length > 0) {
    types.push(`${categories.kognitos.length} Kognitos`);
  }
  if (categories.postgresql.length > 0) {
    types.push(`${categories.postgresql.length} PostgreSQL`);
  }
  if (categories.graphql.length > 0) {
    types.push(`${categories.graphql.length} GraphQL`);
  }
  
  return types.join(', ');
}
