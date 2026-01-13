/**
 * Data Source Summarizer Types
 */

import type { DataSource } from '../../../../../types';

/**
 * Interface for data source summarizers
 * Each summarizer handles one type of data source
 */
export interface DataSourceSummarizer {
  /** The data source type this summarizer handles */
  type: string;
  
  /** Build a summary for a data source */
  summarize(ds: DataSource): string[];
}

/**
 * Registry of all summarizers
 */
export type SummarizerRegistry = Record<string, DataSourceSummarizer>;
